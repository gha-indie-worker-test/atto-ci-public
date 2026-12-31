# StringBuilder and text sink v1

Status: **candidate API; NOT_EXECUTED on every guest backend**. No new grammar or host-library permission. Complements [Unicode scalar indexing](collection-slice-spread-v1.md), [immediate channel probes](../spec/27-channel-immediate-probes.md), and the existing ByteRegion/ByteBuffer candidate in atto-common-source.

## Layering and surface

Use one owned, mutable StringBuilder in alloc.text, re-exported by std.text. A fixed-capacity builder over an exclusively borrowed byte view is the core.text counterpart; neither implicitly calls a host allocator. A core.text.TextSink interface abstracts synchronous text emission, not asynchronous channel writes. Names below are API signatures in pseudocode; precise Atto syntax follows the existing interface, receiver, effects and ownership rules.

| API | Meaning |
|---|---|
| StringBuilder.with_capacity(initial_bytes, max_bytes, allocator) | Checked explicit allocator and bounded growth; empty builder |
| FixedStringBuilder.from_buffer(exclusive region) | No heap allocation; fixed capacity; lifetime-bound |
| append(char), append(string), append(StringView) | Append scalar or immutable text using exclusive receiver; returns void or typed error |
| append_utf8(ByteView, offset, count) | Borrow and strictly validate complete UTF-8 byte range, then append atomically |
| append_chars(bounded char sequence) | Preflight complete bounded input, no implicit unbounded materialization |
| append_line(string), append_line() | Append value and LF atomically; no OS newline conversion |
| reserve(additional_bytes) | Checked capacity increase; content unchanged |
| len(), byte_len(), capacity_bytes() | Scalar count, UTF-8 byte count, capacity in bytes |
| clear(), truncate(scalar_count) | Reset or truncate at scalar boundary; retain storage |
| view(), utf8_view() | Immutable borrowed StringView or byte view; no mutable raw text access |
| to_string() | Explicit independent immutable snapshot, with allocation/error contract |
| finish() | Consume builder into owned immutable string; reuse allocation only when layout/lifetime/allocator permit |
| finish_utf8() | Consume builder into owned byte region/buffer with logical length, never expose unused capacity |
| TextSink.append(char/string/StringView) | Synchronous, exclusive receiver, checked errors, no suspension; implemented by builders and formatter sinks |

A fixed builder cannot transfer borrowed storage into an escaping owned String. Its finish must either be unavailable or explicitly copy into a supplied allocator. Prefer explicit separate copy and consume paths; names not yet ratified. Formatting integers, booleans and other types uses existing core.fmt / explicit formatter contracts, not arbitrary implicit toString, host reflection or allocations. No implicit numeric coercions or normalization. No mandatory fluent mutable-reference returns.

## Invariants and errors

* Representation is valid UTF-8; char is a Unicode scalar (U+0000..U+10FFFF excluding surrogates). Preserve NUL, BOM, combining marks and noncharacters literally. String length counts scalars, not UTF-16 units, bytes, or graphemes.
* Reject malformed UTF-8 (overlong encodings, surrogate encodings, truncated sequences, stray continuations, out-of-range scalars). append_utf8 validates a complete range; an explicit incremental decoder handles split channel frames, bounded pending suffix (0–3 bytes), EOF error and transactional decoder state. Never silently replace or normalize. ByteBuffer remains arbitrary binary.
* Maintain 0 <= byte_len <= capacity <= max_bytes, and exact scalar count. Before writing validate ranges, input, scalar count and checked size arithmetic; reserve quota and storage before publishing. Validate range with offset <= length and count <= length-offset. Preflight bounded input and error precedence: range/type/encoding, then overflow/capacity, then allocation. A failed operation leaves bytes, logical lengths, ownership and capacity unchanged. No host malloc fallback. Growth policy is implementation-specific; amortized linear construction with bounded geometric growth is desirable.
* Mutations require an exclusive loan; no builder/view aliases overlap a mutation. Reject use after finish, escaped borrowed view, cross-actor borrowed storage, and unproven loans across suspension. No builder is implicitly Copy or Sendable. No implicit deep clone, hidden GC, or exposing stale unused bytes. For fixed storage, capacity exhaustion is a recoverable typed error. clear need not erase storage; a distinct explicit zeroization API can be specified later.
* Append operations are non-suspending; do not block scheduler carriers. Work scales with input; enforce tenant byte/CPU budgets and bound bulk work. Do not claim constant-time indexing or zero-copy for all backends.

## Channel and stream interop (std.text / std.io)

Channels of string accept owned immutable snapshots or finished values; channels of char transport individual scalar values; ByteBuffer channels transport owned binary chunks. Use existing typed writech/readch and move/loan contracts rather than new channel operators. For example (illustrative):
```atto
let mut b = StringBuilder.with_capacity(64, 4096, allocator);
b.append("Hello ");
b.append('🌍');
b.append_line("!");
const text = b.finish();
const outcome = try writech text_ch, take! text;
```
Accepted commits exactly once; Full(original) and Closed(original) return the same owned payload. No wait registration on immediate probes. For awaited writes, use existing suspension/future/cancellation semantics; do not retain mutable builder loan or borrowed view across a suspension without checked lifetime proof. A separate TextWriter/AsyncTextSink adapter may own an immutable pending chunk and cooperatively await byte-bounded backpressure; cancellation and partial writes expose committed progress, never imply atomic multi-chunk sends. Channel adapters are hosted std, not core or alloc. A bounded read adapter appends one string/char or validated decoded byte chunk at a time; failure retains/reports the unconsumed owned input, and EOF with incomplete UTF-8 is an error. No unbounded drain or blocking IO by default.

## Verification and rollout

1. Implement fixed-capacity storage and UTF-8 scalar validation, then allocator-backed growth and immutable ownership conversion.
2. Reconcile existing std.buffer ByteBuffer / alloc.ByteRegion and Java strict UTF-8 PR #1363; reuse existing checked range, ownership and UTF-8 operations, not duplicate production primitives.
3. Implement formatting, bounded incremental decoder, string/char/buffer channel adapters, and cancellation/close/backpressure tests.
4. Conformance: empty/ASCII/NUL/BOM/combining/astral/noncharacter inputs; all scalar widths and invalid byte classes; exact-fit/exhaustion, invalid range, checked overflow, allocation failure, overlapping views, use-after-finish, truncated EOF, split scalar at each byte boundary, rendezvous/full/closed and cancellation controls. Test byte and scalar counts, output byte identity, rollback and leak-free retirement.
5. Prove concatenation preserves valid UTF-8, checked capacity arithmetic, failure atomicity, exclusive ownership and exact-once channel disposition. Require real compiled guest positive and semantic-negative execution on Java, Rust, LLVM, Forge, Wasm, .NET, Cranelift and JS; native AOT and no-GC/allocator evidence independently. Host models are not compiler proof. Every guest profile remains NOT_EXECUTED until exact-head stepful receipts exist.

## Stack and actor-local ref32 storage profile (candidate, 2026-12-03)

Use the existing [ByteBuffer contract](byte-buffer-v1.md) and sealed OwnedBytes/ByteRegion ABI. core.text consumes ByteView / MutByteView, never imports std.buffer; alloc.text can own a ByteRegion; std.buffer adapters lend a checked view without copying. The reference offset is not a guest-visible pointer or a standalone capability.

- FixedStringBuilder may use a statically sized inline stack array, caller-provided exclusive storage, or a pinned region. Its lifetime is limited by the backing storage. Stack placement is permitted only after escape/liveness analysis proves no escaping view, returned borrowed storage, cross-actor transfer or suspension that invalidates its frame. An inline stack array is not implicitly promotable into an owned string. Snapshot into an explicit allocator or copy to a destination view.
- Growable StringBuilder allocates in the active actor/tenant arena; store an authenticated arena-relative ref32 with allocation extent and generation metadata according to the existing arena ABI, not a fabricated raw address. Offsets, extents and capacities must fit the actual arena profile, including reserved sentinel values, alignment and metadata. A 32-bit reference does not guarantee a usable 4 GiB allocation. Empty storage must use the canonical empty representation.
- Before narrowing, reject negative values, out-of-profile sizes and arithmetic overflow. For nonempty storage check offset != reserved-null, offset <= limit, extent <= limit-offset, and validate the authenticated allocation's actual extent, owner/tenant, actor generation and allocation generation. Admission must also enforce alignment and active exclusive loan. Arithmetic alone is not an authority proof. Never advance/wrap a generation into a reusable stale identity.
- Append preflight: used <= capacity, incoming <= capacity-used, added_scalars <= incoming; only then compute lengths. In a grow path, choose a checked capped capacity and reserve the **peak** old-plus-new storage charge (including allocator metadata and fragmentation charges required by the allocator) before copying. Publish replacement only after successful copy, then retire old storage exactly once. If quota/alloc/copy preflight fails, retain old region, bytes, lengths, and accounting. In-place growth may avoid double charge only when proven atomic by the allocator.
- A live borrowed view blocks mutation, growth, move or retirement. No outstanding loan may observe a freed or relocated region. Ref32 cannot be sent raw to another actor; a channel transports a detached immutable value, or an explicitly admitted affine handoff with destination-valid identity and quota reservation. Stack-backed storage cannot escape through a channel; a copy or proven independently owned payload is required.
- Small-buffer optimization is optional, not ABI. Stack vs actor heap placement must not change source semantics, error ordering, or lifetime rules. Report stack frame usage, allocation count, peak arena charge, growth copies and host allocation separately. Fixed append must require zero allocation after setup; guest AOT/no-GC claims require compiled artifact evidence, not a host oracle.

Companion conformance PR #943 adds a host-only arithmetic/ownership model and tests. This model does not verify the allocator, escape analysis, runtime generation issuance or scheduler implementation. Backend integration must reconcile Java #1146/#1273, LLVM #742, .NET #173 and borrow checker #19/#29; no existing draft is certified by this specification.

## Incremental decoder transaction and channel lifecycle (candidate)

The decoder's private state is a valid incomplete UTF-8 prefix of at most three bytes, not an arbitrary byte array. Empty input is legal. Validate every available continuation immediately, including E0/ED/F0/F4 second-byte restrictions: a prefix that cannot possibly complete is malformed even before EOF.

For each bounded, owned byte chunk, scan pending prefix plus chunk without modifying builder bytes, reserve all required complete-output capacity and physical accounting, then commit complete UTF-8 bytes and the new pending suffix together. The suffix is inline state and charged independently of logical output bytes. On malformed input, truncated EOF or capacity/quota refusal, both old builder and decoder state remain unchanged; return the same owned input for caller disposition. No partial append on this operation. On EOF, nonempty pending is a typed truncated-input error, not replacement text. Decoder reset/discard is explicit and non-suspending.

A suspended read owns no mutable builder/view loan. Receive the owned chunk first, reacquire a valid exclusive receiver, then perform the synchronous transaction. If cancellation occurs after read admission but before append commit, the task must retire or return that owned chunk exactly once, never re-read it implicitly. If output is detached for write, a pending send has its own affine ownership state; accepted sends cannot be retried, and Full/Closed recover the original payload. Stack storage is never published to a different actor. Cross-actor copy or an explicitly authorized affine handoff uses destination quota and valid destination identity.

The portable core scalar algorithm can be implemented with small bounded counters and bytes; it does not require a guest host decoder, locale, UTF-16 or dynamic dispatch. On a fixed sink, use a two-pass validation/reservation then nonthrowing commit; pending state occupies at most three bytes (plus metadata). For a growable sink, peak charge and lifetime invariants above apply. Do not stage an entire unbounded chunk on the stack.

Conformance companion #943 tests every valid Unicode scalar at every interior byte boundary, immediate malformed-prefix rejection, retry and EOF rollback, and mixed complete/pending output. These are reference-model checks only; guest compilation, actual channel scheduling and physical allocation accounting require separate receipts.

## Shared scalar kernel integration

Reuse common-source #208's exact `stdlib/core/unicode.atto` transition kernel (blob d05e83b6ae736c974f8aae63a17b60f2630c7133). Do not introduce a second production UTF-8 state machine. The StringBuilder-specific scalar admission candidate lives in conformance #943 at `reference/string-builder-preflight-v1.atto` (blob 4d0536027a6095d2fd14e87963d4e74f9fbe936b). Its 40-assertion guest fixture and intentionally wrong first assertion are compiled from identical input across independently pinned JS, Rust/Wasm and LLVM profiles.

The preflight kernel checks *metadata arithmetic*, not the bytes themselves. Only a trusted library transaction scanning the same immutable source view may derive old/new UTF-8 state, pending count and emitted count. Ordinary integers and status 0 are never an authorization to mutate, construct a string, reserve quota, or move ownership. At most 65,536 incoming bytes per transaction is the candidate bounded profile, not a limit on all strings or a claim about allocator capacity. A zero-capacity sink may retain a pending prefix in separate inline decoder storage; that storage must still be accounted against physical budgets. Error ordering is invalid metadata, incomplete EOF, inconsistent byte counts, then output capacity refusal; byte validation and authority checks precede the metadata calculation. No new public ABI or allocation authority.

Local Z3 4.13.3.0 executed `formal/string-builder-preflight-v1.smt2` (blob dd440c6b99ffa609161853ead2517e933181a2bc): six UNSAT obligations and two SAT controls, including zero-output pending storage and a data-loss witness if byte conservation is omitted. The model is arithmetic only, not an implementation-level refinement or physical allocation proof. Production fixed/growable builder, real views/loans, ownership transfer and channel backpressure remain separately gated.

## Candidate bounded growth policy

The portable scalar reference `reference/string-builder-growth-v1.atto` in conformance #943 computes a proposed capacity, never allocation authority. Given 0 <= used <= capacity <= maximum <= 4294967295 and 0 <= incoming <= maximum-used, retain capacity if required = used+incoming fits. Otherwise choose required for an empty buffer, or max(required, min(maximum, 2*capacity)). Use the subtraction-first check capacity <= maximum-capacity before doubling. Malformed or out-of-budget metadata returns the candidate -1 status. A physical arena may impose a smaller maximum because of reserved offsets, alignment, metadata and quotas. The 32-bit ceiling is a representation bound, not an allocation promise. Do not shrink implicitly.

The capacity decision is separate from allocation: before acquiring replacement storage, reserve the peak old+new physical charge, including allocator charges, using the active authenticated domain. A valid plan may fail peak admission. Reserve/copy/publish/retire is failure-atomic; if allocation fails, retain original bytes, lengths, region identity and accounting. In-place growth is allowed only with the allocator's independently established atomicity contract.

Conformance includes 25 guest assertions and a deliberate false first expectation plus a six-obligation/two-witness arithmetic model. Local Z3 4.13.3.0 checked exact blob c959ac8db34ebf465873af4374568497873046e4. Neither the scalar planner nor the SMT model proves actual allocator behavior or stack placement.

## Growth rollback and generation issuance clarification

Failure atomicity applies to the existing builder's observable contents, old allocation identity, live ownership, and charged allocation total. It does **not** require rewinding the allocator's internal generation counter after a successfully reserved but unpublished replacement is retired. Generation issuance must be monotonic (or use another independently proven non-repeating identity scheme); an exhausted generation is never recycled. Zero or retire an unpublished replacement before reuse. Preserve the old live region until replacement admission, copy and publication all succeed. After publication, retirement must be a non-failing internal transition with no exposed intermediate dual owner. Cancel or reject before publication; do not synthesize an ordinary recoverable error after publication. A live loan excludes replacement.

Conformance #943 adds `reference/string-builder-growth-transaction-v1.cpp` and an abstract SMT-LIB transaction model. The fixed two-slot, eight-byte-per-slot reference covers quotas, partial copy rollback, generation exhaustion, stale handles and no-growth operations. It models capacity charge only, not production allocator metadata, actor authorization, concurrent reclamation or channel transfer. The actual arena implementation must refine these behaviors with full domain identity and authenticated loan authority; a host reference handle is not the guest ABI.

## Fixed arena host integration milestone

Rust compiler PR #417 now includes a separate fixed caller-backed arena candidate in src/owned_bytes_v1.rs, alongside the pre-existing Vec-backed prototype. The four-descriptor host arena uses first-fit disjoint intervals, an aggregate charge ledger, per-region metadata allowance, monotonic nonwrapping slot generation and checked arena epoch. The host API borrows the entire arena immutably for views and exclusively for mutation, retirement and growth. This coarse borrow is intentionally conservative. A host slot/epoch handle is not a guest ref32 encoding, and epoch uniqueness must be issued by the trusted runtime, not by an arbitrary guest or user-chosen integer. Region payload offset zero is internal to this host profile; do not infer a valid guest null offset. Fixed backing memory may be stack, static or arena supplied according to caller lifetime; this reference does not prove placement or production zero-GC. The ledger models active region charge and per-region allowance, not actual global allocator residency, alignment or full TenantVM metadata. Retire/drop clears exposed backing bytes through ordinary host writes, not certified secure erasure.

No public ABI change: the canonical std.buffer gate remains fail-closed. Production admission still requires real allocator/actor authority, authenticated epoch issuance, actual compiler lowering, cross-actor handoff and full integration CI. The shared conformance SMT model tests first-fit bounds, disjoint extents and metadata-inclusive charging; it is not an implementation refinement proof.

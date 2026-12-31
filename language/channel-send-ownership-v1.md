# Channel send ownership and directional symmetry (v1)

Status: owner-approved design direction; compiler and runtime conformance pending. Extends [directional I/O](io-direction-shorthand-v1.md), [unary receive](unary-read-expression-v1.md) and [ownership](../spec/04-ownership-and-memory.md). Does not alter endpoint-specific outcome types, numeric shifts, or select mode semantics.

## Single-value sends

For a statically resolved writable endpoint, `x >> ch` and `ch << x` are equivalent sends of one payload. The former is a new explicitly typed value-first alias, not a continuous pipe. `readable >> val item`, `val item << readable` and `val item = << readable` remain receives. Resolve endpoint-to-endpoint forms under the separate endpoint-piping contract; reject ambiguous dual-role operands rather than guess. Preserve existing numeric shifts and generic closers. Evaluate operands once, in their written left-to-right order; equivalence means same send and ownership operation, not permission to reorder side effects. No arbitrary user-defined operator dispatch.

Both send directions accept:
- `x`: non-consuming; scalar/Copy-compatible value copy, static immutable data with valid storage lifetime, or retain an already-authorized frozen shared handle. Do not infer an exclusive move, deep clone or unique-to-shared conversion.
- `take! x`: explicit exclusive transfer; reject non-owning places, active conflicting loans, nontransferable domains, or uses of the consumed place. A compile-time static constant is not a uniquely owned allocation to move; ordinary value-send suffices.
- `copy! x`: independent outer slots with only proven transitively read-only retained identities; do not implicitly deep-clone or make aliases writable.
- `copy!! x`: explicit independent graph copy, preserving internal alias/cycle topology and checking allocation budgets and ownership.
- `share! x`: convert a unique writable graph into frozen shared ownership only when transitive alias/domain proof holds; invalidate old writable authority. Retaining an already-frozen handle does not consume that handle. Use `val shared = share! x` to retain an explicit reusable handle.
- `borrow! x` / `borrow! mut x`: reject on ordinary queued channels. A future dedicated scoped-loan endpoint may admit these only with an independently proven nonescape and lifetime/acknowledgment contract; rendezvous alone is insufficient.

Example (assuming a compatible string writable endpoint and checked outcome handled by the enclosing context):
```atto
const string x = "foo";
x >> chy;
chy << x;
// x remains usable
```
For an ordinary unique runtime buffer use `take! buffer >> chy` or `chy << take! buffer`, or explicitly choose copy/share. An unqualified non-Copy unique graph is a compile-time ownership error. All operations must independently satisfy the endpoint payload predicate, isolation and serialization rules. Neither share nor copy launders an inadmissible capability.

## Operator precedence and observable evaluation order (normative)

Ownership bang operators are prefix unary expressions. Their operands include tighter postfix member/index/call expressions according to the ownership grammar. They bind more tightly than either binary channel direction operator. In particular:

| Source | Required grouping |
| --- | --- |
| `copy! x >> foo` | `(copy! x) >> foo` |
| `foo << copy! x` | `foo << (copy! x)` |
| `copy!! x >> foo` | `(copy!! x) >> foo` |
| `take! x >> foo` | `(take! x) >> foo` |
| `share! x >> foo` | `(share! x) >> foo` |
| `borrow! mut x >> foo` | `(borrow! mut x) >> foo` (ordinary channel rejects the loan) |
| `copy! x.field >> foo` | `(copy! (x.field)) >> foo` |

Never implicitly parse the first example as `copy! (x >> foo)`. Explicit parentheses around an I/O outcome express a different AST and are checked on that outcome's own type/effects. Do not require or insert parentheses to change the grouping. Preserve the exact distinction between copy! and copy!!, required bang whitespace, numeric shifts, generic closing tokens and receive declarations.

For an ordinary standalone send, evaluate operands once, in written left-to-right order. Ownership preparation is part of evaluating the payload expression, **not a post-send operation**. The prepared value must exist before any send attempt, waiter registration, queue/rendezvous admission or publication can occur. Static type/effect validation is not a runtime send attempt.

- `copy! payload() >> endpoint()`: evaluate payload(), complete the shallow copy (or report its failure), evaluate endpoint(), then attempt one write with the copied value.
- `endpoint() << copy! payload()`: evaluate endpoint(), evaluate payload(), complete the shallow copy (or report its failure), then attempt one write with the copied value.
- `copy!!` completes its graph snapshot; `take!` consumes its source into owned temporary storage; `share!` completes authorized freezing/retention before the send attempt. An ordinary queued send of a borrowed value is rejected before codegen.
- In the forward form, a failed payload evaluation or ownership operation prevents endpoint evaluation and all send effects. In the reverse form, a failed endpoint evaluation prevents payload evaluation. A failure evaluating the endpoint after a forward payload was prepared must retire/recover that temporary under ordinary ownership/unwind rules, not undo a completed take or freeze or pretend a write was attempted.
- Runtime closure, full capacity, immediate probes and backpressure are send outcomes, not permission to skip an earlier observable ownership operation. Retain the same prepared snapshot/owner through pending, wakeup, re-probe and cancellation; never repeat the operand evaluation or copy on retry. A precommit failure cannot publish a message; dispose or recover the temporary exactly once per the endpoint contract.
- Optimizations may fuse or elide physical copying only under a proof of equivalent observable values, ownership, failures, effect ordering and lifetime; no admission of the original mutable graph followed by a later copy.

For example, the conceptual expansion of `copy! x >> foo` is `val tmp = copy! x; val sink = foo; send_prepared(sink, tmp);` with compiler-generated ownership-aware temporaries and no implied extra copy. This is pseudocode for lowering, not a new public function or spelling. Reverse syntax evaluates the endpoint first.

**Select-specific exception:** a select guard is a conditional reservation, not a standalone send expression. Preserve the existing selected-only take rule: a losing arm must not consume its source; no irreversible ownership change during speculative registration. A selected arm must finish ownership preparation before message publication. Any non-consuming snapshot prepared speculatively must be permitted by the select contract, be evaluated at most once, and be released if it loses. Reject unproved effectful or irreversible preparation rather than silently change ordering. This rule does not authorize a late copy after publication, even for rendezvous or immediate writes.

Compiler AST, formatter, typed IR, and runtime event traces must independently witness this ordering. For ordinary sends the required trace is payload evaluation / ownership preparation / endpoint evaluation / send attempt in value-first order, or endpoint evaluation / payload evaluation / ownership preparation / send attempt in sink-first order, followed by at most one commit. An early error truncates the trace; a pending retry cannot repeat its preparation prefix.

## Admission, cancellation and failure

Distinguish source-place consumption from channel admission. Evaluate an explicit take once: the source place becomes unavailable and its ownership enters a pending send/operation-owned escrow. Only one successful admission transfers escrow into the queue or rendezvous receiver. On a precommit rejection, cancellation, timeout or close, recover the original owned payload through the existing typed failure contract (or defined owner-teardown disposal if no surviving claimant); never silently resurrect the moved variable. A recoverable immediate probe must preserve Full/Closed original payload identity. For select, losing guards must not commit a move: reserve the place while selecting and consume it only if the arm wins; reject ambiguous simultaneous reservations or unsafe operand effects. No success-before-admission, postcommit rollback, duplicate disposal or stale-generation completion. Preserve ordinary checked outcomes and report unsupported recovery semantics rather than silently drop a move-only payload.

## Borrow checker and lowering

Use one checked send IR with explicit payload action, operand evaluation order, endpoint witness, ownership domain, effect set and result. Distinguish source loans, reservation, move escrow, queue ownership, receive ownership, recovery and destruction. Reject ordinary call-style temporary loan inference for queued payloads. Track all aliases, partial moves, overlapping borrows, branch joins, loop reentry, exception/cancellation paths, critical state and suspend boundaries. Do not capture physical stack pointers; pending payload belongs to owner-scoped logical storage. Do not publish stack-backed or foreign-arena references unless a valid lifetime/domain proof or explicit allowed copy/transfer makes them safe.

## AOT and zero-GC requirements

Static immutable strings may reuse valid static backing; scalar/descriptor copies may be inline. No mandatory boxing, tracing GC, deep copy or allocation for immediately admitted scalar/static values. Shared handles may use proven deterministic reclamation (including bounded refcount/arena policies); no implicit mutable sharing, cross-domain pointer portability or process-heap fallback. Charge pending frames and owned storage to the contextual allocator, reclaim exactly once. Separate host-runtime GC from guest-owned memory evidence. Cross-worker/native/tenant sharing is profile-specific, not guaranteed by syntax.

## Shared ownership lifetime and retirement

An ordinary admitted frozen shared payload owns its own strong retain in an independently compatible lifetime domain. Dropping the original sender's ordinary shared handle must not revoke another owner's access. A pending shared send retains exactly once before admission; rejection releases that pending retain once; successful admission transfers it into queue/receiver ownership. Receipt transfers an existing retain, not a second implicit retain. No graph clone is implied. Physical payload reclamation occurs exactly once after the final strong ownership and active read lease retire; weak handles neither retain the payload nor resurrect it.

A revocable actor-owned region is a distinct capability/lifetime profile. Explicit retirement may block new admission, read or retain while existing physical storage is retained until all references and active leases quiesce. A host model whose exclusive region owner automatically revokes on drop is not evidence of independent shared-owner lifetime. A compiler must prove an independently compatible lifetime domain or reject that send; do not silently reinterpret ordinary sharing as borrowing from a revocable sender arena.

Bounded reference counts must prevent overflow, zero-to-live resurrection and double release. Reusable control slots must fence incarnation identity and individual retain/lease settlement (or prove an equivalent affine ownership discipline): an old-generation completion cannot decrement, revoke, or read a new occupant. Validate the identity at the same linearization point as the mutation. Do not recycle a slot until all strong ownership and active read leases are quiescent and actual contextual payload destruction is complete. A weak reference does not authorize reuse of a stale address. Generation or handle exhaustion must fail closed or retire storage under a proven bounded policy; never silently wrap identities. Static immutable storage may omit reference counting when lifetime is independently proved. Real native atomicity, allocator placement, cross-domain admissibility and active-reader quiescence require separate backend evidence. These rules do not prescribe tracing GC or a universal refcount representation.

## Checked standalone send lowering witness

A compiler must preserve a checked ownership action and separate identities for the original value, prepared payload, admission ticket and (where present) recovered owner. These are logical IR identities, not a requirement to materialize four runtime heap objects. Both directions use one typed send operation, but the operand evaluation edges preserve written source order. The selected ownership action must be justified by the actual type, provenance, effect and endpoint-domain checks; an annotation or a Boolean supplied by an untrusted caller is not a proof.

A restricted standalone lowering witness distinguishes payload evaluation, ownership preparation, endpoint evaluation, registration, retry, commit, rejection and settlement. An endpoint failure after preparation takes an unregistered cleanup edge; it cannot perform an admission abort on a nonexistent ticket. The retry edge carries the original prepared identity and must not loop through preparation. A success edge transfers the prepared owner once; a recoverable failure returns it under a fresh recovery identity, and a non-returning failure disposes of it under the checked endpoint contract. No exit may abandon a pending or rejected unsettled owner. A completed take must not resurrect the source on failure; a non-consuming copy or retain must preserve the original value. Fallible preparation with partially completed ownership effects needs its own cleanup proof.

A backend must independently establish that all feasible source/runtime outcomes have corresponding CFG edges, including error and cancellation, and that the emitted instructions implement the witnessed transitions. A valid abstract event graph alone proves neither that correspondence, actual copy/retain semantics, allocation behavior nor runtime liveness. General select reservation and nested operand effects require additional witnesses.

## Outcome coverage of checked send witnesses

Checking only the transitions supplied by a backend is insufficient: the witness must cover every feasible outcome of the selected endpoint contract. For example, an immediate nonblocking admission may return full or closed without publishing; a waiting admission may retry, be cancelled, close or commit. Distinct outcome causes must not be silently collapsed into an unchecked success path. A backend may omit an outcome only with independently checked evidence that it is impossible in that profile. Each rejected prepared owner must follow the actual typed recovery/disposal contract exactly once; unregistered cleanup carries no admission ticket. A structural coverage oracle may conservatively require all listed outcomes, but it does not independently prove their feasibility, completeness of source correspondence, runtime linearization or progress.

## Paired settlement identity

Every checked settlement edge must identify the prepared owner and its admission ticket as one validated association. A mismatched pair is rejected before altering ownership or admission state, even when both identities independently name live objects. An unregistered cleanup does not settle any ticket. A committed or aborted ticket cannot be reused as authority for another prepared payload. Logical compiler identities do not authenticate runtime capabilities; runtime generation and endpoint authorization remain separate obligations.

## Strict adapter admission

A backend claiming the paired-settlement profile must verify its complete typed event inventory using a checker that rejects unpaired commit/abort and legacy direct-send events. Compatibility entry points that admit those events are not evidence for this profile. This restriction applies to the checked inventory even when an event is not reached by the tested guest execution. The checker still requires independently established correspondence between source operations, typed MIR, runtime events and feasible outcomes; a restricted inventory checker cannot certify omitted events or a bypass through unrelated ownership operations.

## Required evidence

Run typed AST/IR equivalence, positive and negative compiled guest tests, allocation counters and bounded admission/cancellation models (including deliberately unsafe counterexamples). Test static string remains usable, explicit move use-after-move, failure identity recovery, share/freeze alias safety, copy depth, ordinary borrowed payload rejection, active-loan rejection, select loser, stale incarnation, and direction/shift disambiguation. Each backend must provide exact-head executed evidence or explicit unsupported status; model results alone are not compiler proof.

# Tooling identity v1 — existing producer convergence

Companion to atto-tooling-identity-v1.md. Status: proposed, not qualification. Audit on 2026-12-09.

## Existing source of truth

Rust #892 and Java #2139 are merged. Main Rust src/index_export.rs::site_key and Java AttoIndexFactsV1.site both emit <function-key>/site/<ordinal>. The AttoIndex FACTS_V1.md contract already admits these optional keys. Rust uses resolved-index suffixes on same-name/arity collisions; Java reports precision:none and zero positions. The common lexical form does not establish identical checked visitation or overload identity. Existing position-free parity (264 facts, five cases, reported by Java #2139) is historical and must not certify current heads.

Use the unit-qualified site key verbatim for a region obligation only after exact compiler/static manifest/map/artifact admission and explicit checked-site correspondence. Position-free and keyless facts remain useful static facts but must not be mapped by guessed line or ordinal. Build-scoped overload suffixes and ordinals are not cross-build persistent keys. Reject ambiguous, duplicate, foreign-function and wrong-unit mappings; no nearest-position fallback.

## Three distinct coverage profiles

- Main Rust function profile: atto.coverage.functions.v1, __atto_cov_fn_N read-only getter returning i32, private counters. Coverage #36 validates function inventory and explicitly rejects a claimed static manifest. Its wasm-function/N identities are artifact-local, not index region keys.
- Historical full-site profile: mutable __atto_cov_N i64 exports. Legacy compatibility is distinct from new strict production profiles; do not silently reinterpret them as getters.
- Proposed full-site profile in Rust #897: __atto_cov_site_N read-only getter returning i64, canonical ranks, independent retained map and exact manifest binding. Not adopted or qualified.

Require explicit profile dispatch and artifact-derived export type/inventory validation before reading counters. No prefix guessing or mixed profile joins. Getter namespace, widths, bounds and saturation semantics are profile-specific. A function-entry hit never proves statement execution or an operation outcome.

## Observation versus semantic review

An artifact observation and semantic qualification are different evidence scopes. With exact artifact binding and independently checked inventory, a function-only profile may produce artifact-local observations without a static manifest. It cannot assert static region correspondence. Legacy mutable exports may produce compatibility observations with no manifest or with an independently verified manifest; even the latter does not authorize strict semantic review. Full-site getters may produce standalone observations without a manifest, but admission to semantic review requires a verified manifest and the explicit checked-site correspondence described above. An asserted but unverified or mismatched manifest does not satisfy this contract. No mode may silently promote such a claim to verified evidence. Semantic review admission alone is not retained-probe completeness, AOT/zero-GC certification, or proof of an operation outcome.

The bounded relation in atto-platform-conformance #1631 separates these scopes, with three manifest states (absent, verified, unverified/mismatch). This is a proposed admission policy, not a claim that every existing collector command enforces it.

## Integration disposition

Rust #897 is an open, Git-reconciled draft with the #1703 regression suite consolidated, not a replacement for merged function mode. Build and guest qualification remain pending. Preserve current linked-source/index admission and disabled bytes; reconcile typed lowering, private globals and independent retained probes before enabling full mode. Coverage #36 is an open draft stacked on #27, preserving function mode; do not force-retarget or claim full-site ingestion. Align both before merging. Profiler ABI_V1.md explicitly defines stream/site ordinals, exact session envelope and separate sampling/spans; map those IDs through independent artifact-derived tables rather than reuse coverage ordinals. Debugger event IDs use scoped runtime identity and separate authorization. Neither runtime consumer may fabricate a source site.

Required controls: mismatch of each digest, duplicate and foreign keys, same line/multiple statements, overloads, synthesized/for-init/cleanup sites, missing static IDs, wrong getter width, mutable exports, profile mixing, saturation, multi-instance loss and exact disabled artifacts. Run actual same-compile index+coverage guest tests before claiming parity. This document is not an implementation or a merge clearance.

## Checked scoped trace inventory candidate

Rust #932 introduces an opt-in same-compilation result containing gated
Wasm bytes and a pre-optimization scope inventory (schema
`atto.scoped-trace-inventory.v1`). Each entry uses a resolved checked
function index, zero-based lexical scope pre-order within that function,
and an optional lexical parent ordinal. Identical operation display names
do not coalesce sites. This coordinate is compilation-local: it is not
an AttoIndex region ordinal, phase/probe registry number, runtime span
ID, dynamic parent, or canonical cross-backend semantic identity.

The producer must enumerate each checked scope exactly once, preserve
parents within the function, reject missing/mismatched begin/end pairs
and enforce a finite inventory budget. Returning the inventory alongside
the bytes does not itself verify provenance or retained sites; consuming
tools need the separately verified exact source/configuration, compiler,
artifact and manifest digests and an independent post-lowering map.
The inventory must not add guest instructions or mandatory runtime
linkage. A stripped artifact requires explicit eliminated-site disposition,
not a claim that every inventoried scope remains executable.

For automatic or macro-generated sites, future canonical identity must
include checked declaration and structural expansion lineage, distinct
expansion occurrences and generic instantiations. Hygiene and checked
effects are prerequisites. Until a shared algorithm is ratified and
implemented, do not derive a semantic identity by hashing a display name,
source position, local token index, or this lexical ordinal. The current
inventory does not implement macro expansion, automatic callable probes,
artifact-local event mapping or cross-backend equality. Actual Rust
compiler qualification is NOT_EXECUTED at this update.

### Recorded scalar specialization provenance

Rust #932 now records the bounded scalar generic lowerer's actual
template ordinal, template name, ordered normalized type arguments and
generated private name at instantiation. The inventory result joins each
record to exactly one checked function index and rejects duplicate or
missing matches. The join uses producer-issued records, not a reserved
name prefix or an inference from source lines. Multiple calls reusing the
same instance do not create distinct declarations; different ordered type
arguments identify distinct instances within this compilation. Unrecorded
lowerings have unknown provenance, not presumed original-source identity.
This is compilation-local producer metadata, not a permanent declaration
digest or a complete macro expansion tree. Macro definition/invocation
lineage and hygienic automatic probe insertion remain unimplemented.
Actual compiler execution is still required.

### Source-context UUID projection and expansion lineage

Use the proposed source identity profile in
[core-source-identity-macros-v1.md](../language/core-source-identity-macros-v1.md)
and the shared known-answer corpus in atto-common-source #246. Do not
introduce a competing trace hash or confuse this UUID with the lexical
scope ordinal, specialized function identity or distributed span ID.
A forwarded expansion preserves the already-resolved invocation
context; a generated child appends its canonical u32 child index.
Coordinate trace UUIDs project that path, while routine and explicit
labels deliberately exclude coordinates and expansion indices.
Generic instantiation provenance remains separately recorded: the
same semantic source site may have multiple instantiated artifact sites.

Rust #932 adds a compiler-host projection candidate for the five trace
domains with bounded immutable context and eight shared golden answers.
It validates supplied strings, logical paths and nonzero coordinates,
but does not authenticate the resolver or parse macro definitions or
invocations. Its explicit-coordinate method presently requires a
routine-bearing context; the complete outside-routine overload adapter
is not implemented. The 128-child-depth and one-MiB preimage bounds
are local implementation budgets. No guest macro runtime or new
invocation syntax is added. The canonical invocation remains
`expand! trace.gen_trace_id(...)` where the macro is statically resolved.
Complete build-local collision/duplicate-label admission, parser
snapshot binding, hygienic expansion, and typed UUID literal lowering
remain required before macro qualification.

### Bounded build-local trace identity admission

Rust #932 now has a candidate registry for the five trace-domain
projections above. A typed registration request computes its UUID and
exact preimage internally; labeled forms require a nonempty
resolver-issued declaration key. Equal UUID and preimage and declaration
are idempotent replay; a different preimage under that UUID is a
collision, and a distinct declaration with the same labeled preimage
is a duplicate label. Admission checks precede logical mutation and
rejected requests preserve retained payload accounting. The registry
does not evict; limits are explicit (at most 65,536 entries and 64 MiB
of retained preimage/key payload, excluding allocator overhead).
Allocation failure is not a recoverable logical rejection in this
implementation. The synthetic UUID collision test hook is private.
A registry is not resolver authentication or a complete build inventory:
a future compiler integration must supply trusted declaration keys,
enroll all relevant sites and refuse output on any rejected admission.
No new guest ABI or macro syntax is introduced.

### Immutable direct lexical source snapshot candidate

Rust #932 records scalar start offsets at the actual lexer token emission
sites and converts them to UTF-8 offsets in the same immutable source
snapshot. The opt-in snapshot checks canonical scalar coordinates
against legacy token positions, rejects isolated CR and interior UTF-8
or CRLF boundaries, and validates EOF correspondence. A direct lexical
macro candidate requires the authentic lexer tokens and raw contiguous
`expand!` prefix with its mandatory ASCII whitespace separator.
Comment and string contents are not tokenized as macro invocations.
Membership is snapshot-local and uses an opaque in-process owner
witness; a separately lexed identical source is a different snapshot.
The source digest alone cannot establish membership. Ordinary lexing
retains its token layout and behavior.

The snapshot bridge can supply direct candidate coordinates to the trace
projection, but cannot establish legal parser position, resolved macro
binding, package/path/routine identity or generated-fragment provenance.
No synthetic token list can be supplied to the snapshot constructor.
The parser and trusted resolver must still enroll the admitted macro
sites and remap forwarded or generated syntax before identity registration
and typed literal emission. The four-MiB source limit is local. This
candidate is lexical provenance, not complete macro admission or
cross-backend compiler qualification.

### Restricted parser-owned trace macro fragment

Rust #932 admits an opt-in compiler-host fragment consisting of one
explicit `import namespace alias from "core.trace";` and one
`expand! alias.gen_trace_id(...)` invocation, with optional trailing
semicolon. The static alias is confined to this closed fragment; the
parser requires exact namespace and macro names, direct snapshot
membership and complete consumption. Dot and double-colon qualification
are admitted. No ordinary declarations, duplicate imports, shadowing,
runtime arguments or general macro lookup are admitted in this lane.
The supported arguments are zero, one nonempty const string literal,
or two nonempty const string literals; explicit UUID overloads and
general constant-expression evaluation remain unimplemented.

The parser-owned handle registers through the existing bounded trace
identity registry only when supplied the original source snapshot and
trusted caller-resolved metadata. Automatic coordinate and routine-label
forms require a routine, and labeled forms require a declaration key.
This does not authenticate the caller's package, logical path, routine
or declaration metadata, resolve ordinary program imports, or implement
a guest UUID value. Coordinates refer to this fragment, not a source
file from which it may have been extracted. No general parser/program
integration, user-defined macro hygiene, or AOT emission is claimed.
The fragment is an intermediate host admission API, not a new language
syntax or a substitute for actual compile-time expansion.

### Experimental SIMD literal artifact

Rust #932 introduces a separate host artifact emitter, reached only
after successful registration of the parser-owned fragment. It returns
a nominal compiler-host 16-byte literal and a standalone Wasm module
exporting `uuid_value: () -> v128`. The module embeds the exact canonical
network-order bytes in a single SIMD constant instruction, with no
imports, memory, data, mutable globals or guest hashing instructions.
A separate Wasm consumer may call this export and store the result
for byte-exact verification; JavaScript cannot directly consume v128
as a normal JS value. This is a Wasm SIMD-dependent experimental
artifact interface, not the existing browser guest main ABI, a change
to the language's UUID representation, or general source-language
typed UUID lowering. No runtime allocation measurement is implied;
engine and host compilation/instantiation have their own costs.

Independent locally executed Node 22.16.0 fixture: 4,104 modules
(including eight shared golden values), 8,208 Wasm-to-Wasm return
comparisons, byte-order reversal detected as a negative control.
The actual Rust emitter and parser tests are authored and require
execution on an admitted Rust toolchain. Ordinary program resolution,
typed UUID expression/parameter/return lowering, and alternative
non-SIMD backend representations remain unqualified.

### Closed typed UUID function profile

Rust #932 extends the experimental standalone artifact interface to
a complete, restricted single-function source profile with one explicit
core.trace namespace import, a public main declaration, at most sixteen
Uuid parameters, at most 256 explicit immutable Uuid bindings, and a
single Uuid return or boolean equality/inequality return. Initializers
are admitted trace macro invocations or previously initialized UUID
locals. The same immutable outer snapshot is used throughout. A fresh
compilation-local registry admits labeled declarations under distinct
local declaration ordinal keys; rejected programs publish no artifact
or external registry state. Package, path and canonical routine key
remain trusted caller inputs.

A separate nominal UUID operand/return IR rejects unknown or forward
local references and scalar coercion. The experimental export
uuid_main uses v128 parameters and v128 or i32 result, with immutable
source values copied through SIMD locals, bytewise equality and an
all-lanes reduction. No import, memory, heap, global state or guest
hashing is emitted. This is not the general compiler Type enum, standard
main ABI, mutable assignment support, inter-function calling convention
or native layout qualification. Actual compiler execution is required.

An independent Node fixture executed 13,443 return/equality/inequality
checks over 4,481 input pairs, including all 128 individual bit
positions and a 130-local copy chain crossing the one-byte local
index encoding boundary. The Rust-driven tests exercise the same
adapter contract and reject unsupported source and malformed local IR.
The fixture is not evidence of Rust compiler execution or general AOT
qualification.

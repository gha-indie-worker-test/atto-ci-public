# AttoLang compiler escape facts v1 — proposal

Status: proposed compiler-to-index extension; not a ratified source ABI and not
implemented by all backends. It is separate from `atto-index-facts-v1` and
from the derived rank-certificate/SQLite sidecar. Existing facts-v1 producers
remain valid and simply do not qualify for escape queries until they emit this
extension. A partial or absent extension is UNKNOWN, never NO_ESCAPE.

## Producer contract

Export after name/type/ownership/effect checking and before allocation lowering,
from the compiler's typed HIR/MIR. Never reconstruct facts by scanning source
text, guessed AST shape, emitted machine code or runtime observations. Each
unit is a separate bounded JSONL stream:
- first record `kind=unit`, schema `atto-escape-facts-v1`, unit path,
  exact source SHA-256, compiler ID/version/commit, producer API version,
  analysis-config SHA-256, target profile and accepted/rejected outcome;
- allocation records for class identity objects, struct storage objects,
  closure environments and shared capture cells;
- retaining edges from holder to referent; boundary roots on a specific
  allocation/function value; optional interprocedural function summaries;
- explicit coverage `full|partial`, per-function gaps and rejected constructs.

A stream must bind to the same source/compiler/config/target inventory as the
ordinary facts-v1 stream. The index validates both and publishes atomically.
The compiler must declare every allocation site in the analyzed unit, including
sites that are optimized away later; if it cannot enumerate the full graph,
coverage is partial. Stable node IDs must be compiler-issued and unique within
the unit; use a domain-separated digest of unit identity, qualified function
identity, checked allocation-site ordinal, kind, and closure capture-path
identity. Position-only IDs are forbidden. Recompile/incremental site-map
changes invalidate all derived sidecars.

## Canonical records (proposed)

- `allocation`: `id`, `fn`, `kind` (`CLASS|STRUCT|CLOSURE|CAPTURE_CELL`),
  `site`, `region`, optional `capture_path`, `storage_role`,
  `line`, `col`. Line/column are diagnostic only, not identity.
- `retain`: `from`, `to`, `relation`
  (`FIELD_REFERENCE|CLOSURE_CAPTURE|SHARED_CELL|BORROW_LIFETIME|OWNED_BACKING`),
  `field_path`, `certainty` (`EXACT|MAY|UNKNOWN`), `fn`, `line`, `col`.
  Edges mean retaining/lifetime dependency, not arbitrary data flow. A scalar
  copy or primitive derivation is never a retention edge. A borrowed edge
  records an obligation and cannot legalize an otherwise-invalid borrow.
- `boundary`: `allocation`, `boundary`
  (`RETURN|LONGER_LIVED_STORE|SUSPENSION|ACTOR_TASK|FOREIGN_OPAQUE|DEFERRED|UNKNOWN`),
  `certainty`, `reason`, `fn`, `line`, `col`.
- `function_summary`: `fn`, stable parameter/value IDs, interprocedural
  retain/return effects, dispatch coverage, effect/ownership fingerprint and
  explicit gaps. A call summary is keyed by exact callee identity and consumed
  interface/implementation/analysis fingerprints; MAY dispatch unions all
  feasible known targets and UNKNOWN cannot imply no retention.
- `gap`: `fn`, `feature`, `reason`, `source`; any unsupported CFG,
  reflection, dynamic dispatch, foreign effect, exceptional cleanup edge or
  dependency must be represented. A rejected unit cannot claim complete facts.

The full JSONL wire details, closed enumerations and maximums will be specified
after compatibility review. This proposal intentionally does not use node
ordinal or source line as stable identity.

## Semantics shared by every backend

Holder-to-referent edges propagate may-exposure forward. Return/store/deferred/
continuation/actor/foreign/unknown roots are independent bits and may coexist.
Partial coverage contributes UNKNOWN to every allocation in that analysis
scope. A complete graph can still have a local node with no known boundary;
that is not automatic placement permission. Borrow checking and ownership
validation precede placement. Suspension requires a valid continuation region,
not the expired activation carrier stack. Actor/task exposure does not grant
closure transport or shared mutable access.

Class identity observations, struct copy/move semantics, nested references,
closure code/environment separation, capture mode, shared cells, destructor
order, panic/error paths, exact-once cleanup and stable address observations
must survive every optimization. Cycles require a separately qualified owner/
reclamation strategy or rejection in the selected zero-GC profile.

## Atomic index admission and freshness

The index must:
1. Parse the whole stream under byte/record/string/nesting budgets and reject
   unknown fields/enums, duplicate IDs, dangling edges/roots, cross-unit IDs,
   malformed digests, invalid path encoding and inconsistent coverage.
2. Require the same source SHA and compiler commit/config/target as ordinary
   facts-v1. Require the current complete transitive dependency manifest and
   exact consumed fingerprints for every summary used.
3. Derive ranks/certificates independently; reject producer-authored
   `NO_ESCAPE` flags. Bind sidecar to source/fact receipt, producer, target,
   analysis scope, stable node inventory, edges, roots and coverage.
4. Publish graph, rank proof and provenance in one generation-bound
   transaction. Fact, compiler, dependency, site-map or target changes delete
   or stale the sidecar atomically. Readers recheck before every query.
5. Return UNKNOWN for missing, partial, rejected, unsupported or stale facts;
   never silently downgrade those cases into a successful empty graph.

## Backend qualification matrix

Run the exact same public graph fixture corpus through independent producers
and their own graph solvers in `.java`, `.rs`, `.llvm`, `.forge`,
`.cranelift`, `.wasm`, `.net`, `.js` (and `.wasmtime` where relevant).
Then add actual source-driven guest programs for local/return/store/deferred
class, inline struct, nested aggregate, immediate and escaping closure,
borrowed capture, mutable shared cell, virtual/indirect calls, recursion,
phi/alias/loop, actor send rejection, live-across-await, cancellation, trap,
foreign retention and cleanup. Compare normalized stable semantic facts and
independent lifetime/ownership decisions; do not compare target object layout.

For each qualified cell require exact compiler source/tree/fixture/toolchain
receipts, stepful source-owned CI or independently authorized private carrier,
actual compiler output (not a reference graph), guest result, allocation
counter with positive calibration, optimized-vs-unoptimized equivalence and
negative tests that produce diagnostics before executable IR. A host oracle,
source-free runner, zero-step workflow or matching empty stream is not
compiler/guest parity.

## What this proposal does not claim

No backend currently inherits qualification merely by adopting this document.
The sidecar API in atto-index.rs #128 consumes an asserted graph; it is not
this compiler producer. No storage ABI, syntax, implicit promotion, reference
counting, tracing-GC fallback or cross-actor callable transport is authorized.

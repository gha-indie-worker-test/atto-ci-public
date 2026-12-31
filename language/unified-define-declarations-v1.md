# Unified define declarations v1

**Status: owner-requested design target for unit, dimension and protocol; remaining spellings and semantics are recommendations for review. NOT_EXECUTED on compilers.** This is a declaration-family proposal, not a blanket change to reserved keywords or existing source grammar.

## Grammar and identity

`define [pub] Kind Name ...` introduces a named definition in its admitted lexical/module context. The existing kind-specific grammar is authoritative for old profiles: this proposal does not automatically admit braces, as/end, modifiers, type parameters or with blocks for every kind. Keep `declare` as a distinct declaration/signature without a definition where already admitted. Ordinary const/val/let bindings, import/export, spawn, new/make and expression literals need no define. Reserve new kind words contextually after define and admitted modifiers, not globally. Unsupported kind/suffix rejects; do not silently lower it to another kind.

| Kind | Identity / meaning | Status |
| --- | --- | --- |
| class | nominal identity-bearing object | existing family |
| actor | nominal isolated concurrent entity | existing family |
| struct | nominal value type | existing family |
| enum | nominal enumeration/tagged union | existing family |
| trait | nominal reusable requirement/behavior contract | existing family |
| interface | nominal member contract | existing family |
| fnc | named routine | existing family |
| type | transparent alias/type expression (proposed define wrapper) | target |
| module | scoped declaration container | existing family |
| namespace | name scope, no runtime object | contextual target; reconcile import rules |
| supervisor | runtime-owned nominal supervision entity | existing target |
| singleton | one instance per declared lifetime/scope, not global by assumption | contextual target; lifecycle unresolved |
| macro | compile-time expansion definition | existing proposed feature |
| marker | nominal tag | existing proposed feature |
| brand | nominal structural-identity constraint | existing proposed feature |
| capability | authority class, never grants authority | existing open RFC #572 |
| record | transparent closed named structural shape | recommended |
| tuple | transparent ordered tuple type shape | recommended |
| map | transparent Map<K,V> specialization | recommended |
| dimension | normalized compile-time dimensional identity/algebra | requested |
| unit | named exact measurement scale relative to a dimension | requested |
| protocol | nominal interaction contract with roles and states | requested |

The table is an explicit initial allowlist, not proof of lexer support. `mtd` and `constructor` remain receiver/member-specific grammar; a new `define mtd` wrapper needs separate review. Array/List/Set/Vector/Pair/Entry/Option/Result/function-type aliases use define type initially. Service, resource, event, error, effect, annotation, model, test and operator are not automatically new declaration kinds; evaluate existing actor/enum/trait/macro/effect contracts first.

## Structural declaration sugar

Candidate syntax (not parser-certified):

```atto
define record Customer {
    string name;
    int age;
    string email;
}
define tuple Coordinate (float, float);
define map Headers <string, string>;
define type Scores = Map<string, int>;

const Customer c = .{name="Alex", age=32, email="alex@example.com"};
const Coordinate p = .(10.5, 20.5);
const Headers h = {"Accept" => "application/json"};
```

Records compare canonical named field shapes under existing record visibility, mutability, ownership, and brand rules. Field declaration order alone is not a nominal distinction; physical ABI layout remains separately defined. Duplicate fields reject. Tuples preserve arity/order, including explicit zero and singleton forms from unit-tuple-record-v3. In declarations the tuple parameter list is a tuple-type context; it is not a new anonymous expression rule. Map declaration is exactly a transparent specialization alias, not a new nominal runtime container, key-domain restriction, constructor or independent method namespace. All three alias identities expand before type checking and retain declaration provenance in the index; no implicit allocation, boxing, shape coercion, ownership conversion or structural-to-nominal conversion. Nominal differences require struct/class or an admitted brand. No attached methods/constructors on these aliases in v1; deliberate extension mechanisms require separate review. Generic aliases, recursive aliases and open Record syntax use existing or separately ratified type grammar; reject unresolved aliases and unguarded cycles.

## Dimensions and units

Candidate syntax:

```atto
define dimension Length;
define dimension Time;
define dimension Mass;
define dimension Speed = Length / Time;
define dimension Force = Mass * Length / Time^2;

define unit meter : Length;
define unit kilometer : Length = 1000 * meter;
define unit centimeter : Length = meter / 100;
define unit second : Time;
define unit hour : Time = 3600 * second;
define unit meters_per_second : Speed = meter / second;
define unit kilometers_per_hour : Speed = kilometer / hour;
```

Root dimensions use resolved qualified identities, not bare strings. Derived dimensions normalize a finite exponent vector; rational exponent rules follow numerical semantics v1 (initial integer-power surface). Multiplication adds exponents, division subtracts, zero components disappear. Dimensionless is the empty vector, not the Unit type inhabited by (). A base unit without an initializer establishes the dimension's reference scale; additional base declarations require explicit coherent scale. Unit expressions are exact positive rational scales in a declared dimension, checked at compile time. Normalize aliases; reject cycles, zero/negative scale, dimension mismatch, invalid exponent, and unbounded coefficient/exponent work. Offset/log units (e.g. Celsius absolute versus temperature difference) need a separate affine/nonlinear contract; no silent treatment as multiplicative scales. No runtime registry or GC required. Representation is explicit via existing proposed Quantity<Dimension,Rep>; unit conversions preserve dimensional identity and require declared numeric rounding/overflow policy. No implicit suffix notation or expression-level unit multiplication admitted by this document.

```atto
// Illustrative type usage; constructor and conversion API not ratified here.
define type Distance = Quantity<Length, decimal>;
define type Velocity = Quantity<Speed, decimal>;
```

Examples: meter and kilometer are same dimension, distinct scales. Length/Time normalizes to Speed; Time/Time is dimensionless. 36 km/h equals 10 m/s in exact rational reference arithmetic. Addition of Length and Time rejects. A unit definition does not redefine the built-in Unit type, tuple or empty Record.

## Protocols

Candidate interaction-contract syntax for review, extending existing typed mailbox/session research (spec #525); not ordinary trait/interface method matching:

```atto
define protocol RequestReply {
    role Client;
    role Server;

    initial AwaitRequest;
    terminal Finished;

    state AwaitRequest {
        Client -> Server : Request => AwaitReply;
    }

    state AwaitReply {
        Server -> Client : Response => Finished;
        Server -> Client : Failure => Finished;
    }
}
```

Roles, messages, states and transitions are checked and resolved statically. This syntax is illustrative; arrow punctuation, role attachment to actor, projection, recursion and failure edges need grammar review. A protocol governs allowed communication order and role/state obligations; an interface governs available operations; a trait may supply behavior. A protocol has nominal identity and may reference existing message enum/struct/record definitions. Actor mailbox admission alone is not protocol completion. For verified profiles require initial/terminal state validity, declared roles/types/targets, deterministic transition selection, legal branching and projection, affine endpoint ownership where required, explicit cancellation/failure edges, stale incarnation fencing and bounded mailbox checks. Reject send/receive in wrong state, wrong role, wrong message type, use-after-terminal, ambiguous transitions and unknown effects; do not claim deadlock freedom without explicit assumptions and proof. Protocol version negotiation and migration require explicit compatibility, not silently reused identities. Runtime checks remain where external/untrusted messages cannot be statically proven. No new host permissions.

## Integration and verification

Reconcile with spec/01-source-and-syntax.md, spec/16-lexical-and-grammar-reference.md, spec/23-keyword-taxonomy-and-highlighting.md, language/unit-tuple-record-v3.md, language/numeric-semantics-v1.md, language/markers-brands-and-structural-identity-v1.md, capability RFC #572, protocol research #525, comparison contracts #484 (comparison protocols remain trait/interface witnesses, not automatically session declarations). Do not overwrite their grammar or evidence. Existing class/actor/struct syntax remains unchanged.

Use a machine-readable registry for parser-contextual kind recognition and atto-index.rs declaration identity (kind, qualified symbol, canonical type/shape, source provenance, dependencies and profile). Add formatting round-trip, source spans, contextual identifier tests and negative unknown kind tests. Parser/index and typechecker changes first; backend lowering must preserve exact dimension/scale and protocol obligations. AOT requires normalized type metadata and no hidden runtime allocation; proof/evidence tiers distinguish parser, static checking, model, compiled guest and runtime. Require identical shared positive/negative fixtures and exact-head executed receipts across java, rs, llvm, net, cranelift, wasm, js, forge, and wasmtime (host, not separate compiler). All are NOT_EXECUTED for this declaration proposal.


## Compatibility with the existing Verified Core profile (normative precedence)

The already merged [Verified Core quantities v1](../proposals/verified-core-quantities-v1.md), [protocol declarations v1](../proposals/verified-core-protocol-declarations-v1.md), [local mailbox v1](../proposals/verified-core-protocol-mailbox-v1.md), and [standard measurement/refinement staging](../proposals/standard-measure-refinements-v1.md) remain authoritative for their bounded profiles. The unified registry is not a replacement. In particular, the following is the existing profile's source spelling, rather than the illustrative multiparty syntax above:

```atto
define dimension Time;
define unit Second: Time;
define unit Millis: Time = Second / 1000;

define protocol Connection as
    initial Disconnected;
    Disconnected -> Connecting on connect(int timeout);
    Connecting -> Connected on ready;
    Connecting -> Failed on fail;
    Connected -> Disconnected on disconnect;
    terminal Failed;
end

pub fnc main() -> int { return 42; }
```

Existing quantity source forms include contiguous `5000<Millis>`, exact literal `.to_unit<Second>()`, explicit unit attachment in the separate staged #236 proposal, and same-dimension **same-scale** addition/subtraction. Do not erase a non-unit scale merely because dimensions cancel. The existing i64 profile rejects fractional conversions and out-of-range results; no automatic rounding or cross-scale addition. Its earlier-only resolution rejects cycles and duplicate bases, and its bounded budgets (128 declarations, 32 dimensions per unit, exponents -64..64, 256-bit reduced scale components) remain in force. The new rational model checks mathematical identities only, not bounded compiler admissibility: a reassociation whose intermediate expression exceeds the active limit cannot be accepted on the basis of algebraic equality. General derived dimension syntax and user-defined compound unit declarations require a versioned extension. Preserve the standard SI catalog names, case-sensitive symbols and affine-unit separation.

For existing local protocols, preserve exactly one initial state, known terminal states without outgoing application edges, unique (source state, message tag) transitions, consistent ordered typed payloads, and the established limits (64 protocols/file, 128 states and 256 edges/protocol, 16 fields/edge). Do not change wire fingerprints, ordinal ordering, or actor-incarnation authority. The new role/state braces example is a proposed multiparty extension; it does not replace the existing `as/end` graph or certify projection, cancellation, handlers, or runtime dispatch.

Conformance overlap: [derived SI corpus #749](https://github.com/atto-lang/atto-platform-conformance/pull/749) covers checked bounded arithmetic and [typed quantity bindings #606](https://github.com/atto-lang/atto-platform-conformance/pull/606) covers the bounded binding profile. Consume their fixtures and preserve their evidence. The new declaration reference covers registry identity, normalized vectors, exact rational conversion composition and bounded role-aware trace admission only. No previously executed receipt is assigned to a new declaration spelling.


## Structural alias implementation staging (2026-12-08)

[Rust #1675](https://github.com/atto-lang/atto-source.rs/pull/1675) stages a bounded type-only preflight for simple Record, Tuple and Map aliases. In that existing profile the historical spelling is `define type Alias as Map<string,string>;` and `declare type Alias = Map<string,string>;`. The equals-sign define spelling in the proposed unified syntax is a separate grammar target, not an instruction to silently change existing parser behavior. The draft does not add visibility, mixed declaration/function bodies, generic nesting, runtime lowering, or nominal-to-structural coercion. Field shapes compare simple unresolved reference spellings at preflight; full canonical identity must resolve imported and aliased types before assignment or code generation. Preserve inline nominal definitions (`define type Alias as interface Name {}`) and existing union semantics. The standalone alias reference exercises three-node dependency-cycle equivalence with a topological oracle, resolved nominal identities, record order invariance, tuple ordering and Map key/value order. It is MODEL_ONLY, not compiler evidence.

[Reusable contracts and budgets RFC #581](https://github.com/atto-lang/atto-spec/pull/581) proposes `define contract` and `define budget`. Both are candidates for a later version of the initial 22-kind registry; do not auto-reserve these words or conflate a contract with a capability grant. Keep their separate composition, authority ceiling and resource accounting rules. Coordinate with formatter #62 and #65 and existing Rust collection and type alias work #274/#277/#298 before merging compiler implementations.

## Scalar leaf expansion budget (reference-only)

Type interning shares compiler metadata, not runtime values or storage. For a closed
scalar product, each child occurrence contributes its full leaf count even if
its ID is repeated. Empty products have zero leaves. Unsupported dynamic or nominal
representations cannot be treated as zero leaves. Add counts with checked unsigned
arithmetic and reject totals above the configured inclusive cap before allocating
or cloning any lowering plan. This is not a physical ABI layout or permission to
emit a guest. Rust #1675 stages an opt-in bounded bool/int/float Record/Tuple
counter and retains the existing executable `define record ... as ... end` path;
braced alias definitions remain separate preflight targets.

The [bounded reference](../reference-checks/define-scalar-leaf-budget-v1.py)
checks 2,016 cases against integer arithmetic and detects four mutant families.
The [64-bit model](../formal/define-scalar-leaf-budget-v1.smt2) checks equivalence
to a 65-bit sum, no wrap, monotonicity and inclusive bounds: 4 UNSAT and 2 SAT
expected. Executed locally on Z3 4.13.3.0; hosted replay pending. No compiler
execution or backend parity is inferred.

## Candidate scalar byte layout (reference-only)

Rust #280's staged ScalarAbiV1 assigns int/float size and alignment 8,
bool size and alignment 1. Rust #1675 extends the candidate metadata to
closed nested Record/Tuple DAGs, not a universal guest ABI. Preserve #277's
canonical record names and source-initializer order separately, and #1651's
admission budgets. Each direct child occurrence has its own relative offset;
interned identity never shares value storage. Compute least aligned start
at or above the preceding end, checked end, and final tail padding to the
maximum alignment. Empty products have size zero and alignment one; zero
size is not a nonzero storage or identity witness. Reject unsupported
strings, maps, nominal values, malformed graph edges, overflow and totals
above an inclusive explicit cap. No allocation, generated guest, address
dereference, layout equivalence across targets or ownership proof is claimed.

Local [independent oracle](../reference-checks/define-scalar-layout-v1.py):
23,328 cases (10,090 admitted, 13,238 denied), four detected mutant families.
[SMT model](../formal/define-scalar-layout-v1.smt2): 8 UNSAT, 3 SAT in Z3 4.13.3.0.
The model covers one 64-bit alignment/size step with alignments 1 or 8, not
an implementation refinement theorem. Hosted replay pending.

## Checked nested field projections (candidate metadata only)

A projection traverses named Record fields and ordered Tuple positions, rejecting
missing fields, mismatched selectors and invalid DAG edges. Reuse each node's
checked layout but charge each occurrence independently. At each step require
the child extent to fit inside its immediate parent, checked addition of the
relative offset, root extent containment, and alignment. An empty product may
end at the root boundary; it confers no storage authority. Bound traversal depth
to 128 for the Rust #1675 candidate. These are relative offsets, not pointers,
ownership grants, guest loads or stores. The [SMT step model](../formal/define-nested-projection-v1.smt2)
passed six UNSAT obligations and four SAT witnesses locally (Z3 4.13.3.0);
its induction premises must hold at each edge. Rust #1675 adds an independent
scan-based Rust differential test over 4,961 planned layout cases and targeted
nested projection tests; actual Rust execution remains pending. Prefer Rust
for new executable verification harnesses and SMT-LIB for symbolic proofs.

## Bounded scalar-slot expansion (candidate metadata)

Rust #1675 now stages a slot list of nonempty scalar occurrences, ordered by
candidate physical offset. Distinct occurrences remain distinct even when
they share a type ID. Validate root layout and leaf count before expansion;
separately precharge each scheduled nonempty occurrence to a bounded work
credit. Valid zero-byte subgraphs are skipped, not expanded. Scan work is
bounded separately by the per-node fanout limit and the worklist/metadata
bounds; the credit model counts scheduled nonempty nodes, not CPU time.
Reject unsupported values, inconsistent graph edges, byte overflow, and
exhausted credit without returning a partial plan. No runtime storage or
ownership grant is conferred. This is not executable lowering.

The [slot-credit integer model](../formal/define-slot-work-credit-v1.smt2)
passed six UNSAT and three SAT verdicts locally using Z3 4.13.3.0. It proves
the abstract processed + pending + credit conservation with a u64-range
budget; it is not an implementation refinement theorem. A first bitvector
formulation timed out and is not counted as a pass.

The prior reference job on exact head a66867c77aa970d433b3301443eced03f6a6f097
completed with all reference and SMT replay steps successful (run 48161157739,
job 147813699951). That receipt is historical after main reconciliation.
The [Rust leaf-budget reference](../reference-checks/define-scalar-leaf-budget-v1.rs)
ports the historical Python oracle to a dependency-free Rust executable;
the new CI must reproduce its 2,016-case census and four mutant counts.
Rust execution has not yet been established on the new candidate.

## Typed scalar construction plan (candidate IR, not emitted instructions)

Rust #1675 stages an opt-in straight-line plan with typed Init and Load
operations over scalar occurrences derived from the checked shape, plus
one explicit Seal. Init may occur only once per slot, with matching scalar
kind, before sealing. Loads require the same kind and a previously initialized
slot. Seal requires every nonempty scalar slot to be initialized; an empty
product may seal immediately. Exactly one Seal is required. After sealing,
reads are permitted and further initialization is denied. Preserve supplied
operation/evaluation order rather than sorting initializers by physical offset.
The returned plan contains relative storage metadata only, no actual values,
addresses, generated instructions, effects, ownership authority or control-flow
join semantics. Rejected plans return no partial instruction list. Operation
count is bounded independently of slot/byte/work budgets.

The [initialization model](../formal/define-scalar-initialization-v1.smt2)
passed 8 UNSAT and 5 SAT queries with Z3 4.13.3.0 locally. It models two
scalar occurrences, abstract type agreement, and atomic individual steps;
it is not a refinement proof of the Rust checker, a CFG verifier, or proof
of guest loads/stores. New Rust tests include 19,608 planned operation traces
against an independent order predicate; compiler execution is pending.

Historical exact head ff7f1068a8939c90bb77d7b847ca92383aed2ede passed the
reference workflow (run 48226568557, job 148039633887, ten successful steps).
Actual log: rustc 1.100.1, RUST_LEAF_REFERENCE_PASS cases=2016 erase=1267
wrap=646 dedup=200 exclusive=119. Slot credit replay passed as well.
This receipt remains historical after this new head.

## Acyclic definite-initialization joins (candidate IR)

At a control-flow merge, definite initialization is the intersection of incoming
initialized sets, and possible initialization is their union. Track definite
and possible sealing independently. Load requires definite initialization;
Init requires absence of possible initialization and possible sealing. Seal
requires all slots definitely initialized and no possible previous seal.
Each normal return requires definite sealing. All branch edges are considered
feasible; no condition inference. The Rust #1675 candidate accepts only
reachable, topologically ordered blocks with forward edges; cycles, exceptional
edges, and unreachable blocks are not admitted. Independently bound block count,
operation count, and block-by-slot fact cells. Return checked metadata only,
preserving instruction order; no guest execution or runtime authority.

The [join SMT model](../formal/define-branch-join-v1.smt2) passed 8 UNSAT and
4 SAT verdicts in a native harness using Z3 4.13.3.0. It models two concrete
incoming paths and two scalar slots, exact must/may abstraction for each
abstract step and failure atomicity. It is not a refinement theorem for the
Rust implementation or a proof of general looping CFGs. Four sensitivity
witnesses expose incorrect join/guard choices. The Rust candidate adds
1,000 planned diamond cases compared with explicit straight-line path
checks, plus targeted invalid CFGs and mixed initialization/seal tests.
Actual compiler execution pending; no new parity evidence.

## Cyclic initialization fixed point (candidate IR)

Rust #1675 adds a separate opt-in cyclic CFG checker. All edges are feasible.
Entry is seeded with empty initialization and seal facts, and backedges must
join rather than replace this entry path. Summarize each block's gen set,
propagate on a finite must/may lattice to convergence, and validate every
reachable instruction against converged input facts before producing any
checked plan. The transfer only models monotonic initialization and sealing,
not resets, moves, cleanup or exceptions. A repeatable initializer or seal
is rejected; read-only loops and initialization after a loop can qualify.
Require reachable blocks and at least one normal return, but do not claim
termination. Bound block count, operation count, fact storage and propagation
credit independently. No guest instructions or authority are produced.

The [finite-lattice model](../formal/define-loop-fixpoint-v1.smt2) executed
locally with Z3 4.13.3.0: eight UNSAT and four SAT verdicts. It covers gen-only
monotonicity, distribution over joins, entry seeding and the self-loop may
fact, for two abstract slots plus seal; it is not a complete worklist
refinement or termination proof. Rust tests stage 512 loop-CFG combinations
against an independent concrete-state reachability oracle plus targeted entry
backedge regressions. Rust execution pending. No backend qualification promoted.

## Bounded scalar SSA phi admission (separate candidate)

A separate Rust #1675 candidate verifies pure scalar SSA constants, copies,
phi nodes, typed returns and conditional branches. Require exactly one phi
operand per CFG predecessor; operand order is immaterial. Phi operands are
uses at predecessor exits. A definition must dominate that edge source,
or precede its exit in that same block. Ordinary uses require dominance
and strict same-block definition order. All result IDs are unique, kinds
agree, branch conditions are Boolean, and return types match. Entry has
no incoming edges or phis. Every block must be graph-reachable and there
must be at least one return. Cycles do not imply termination. Bound the
graph to 128 blocks and definitions plus phi operands to 65,536 entries.

This is independent of the aggregate initialization checker; combining
SSA values with initialized storage, exceptional edges, ownership and
code generation remains future work.

The [phi-edge SMT model](../formal/define-ssa-phi-edge-v1.smt2) executed
locally with native libz3 4.13.3.0: eight UNSAT and five SAT verdicts.
It verifies bounded diamond predecessor selection and loop-edge admission,
not the general dominance algorithm or compiler refinement. Rust tests
stage 72 operand/order combinations, malformed predecessor coverage,
type mismatches, duplicate IDs, same-block forward uses and loop-carried
phi values. Compiler execution pending; no backend qualification promoted.

## Edge-local parallel copy (candidate lowering metadata)

Phi elimination must preserve simultaneous assignment semantics. Validate
known, type-compatible scalar locations and unique destinations before
eliminating identity copies. For the simple two-phase planner, snapshot
each distinct source that is also a nonidentity destination, then perform
writes using those snapshots or untouched sources. Bound location, copy and
scratch counts; reject rather than returning a partial plan. Scratch IDs
are separate from ordinary locations. The snapshot count is conservative
and not minimal. An optimized cycle-breaking implementation may use fewer
temporaries if it preserves the same semantics.

The candidate assumes disjoint initialized abstract scalar cells; it does
not establish register allocation, storage aliasing, memory authority,
edge splitting, actual SSA integration or guest emission. Rust #1675
adds 1,250 planned four-cell maps/order comparisons plus rejection and
budget tests. [Shared copy targets](../contracts/define-parallel-copy-v1.json)
record ten positive/negative targets, 90 backend evidence cells
NOT_EXECUTED. The [three-location SMT model](../formal/define-parallel-copy-v1.smt2)
was executed locally with Z3 4.13.3.0 (6 UNSAT, 3 SAT); this proves the
bounded abstract 64-bit payload semantics, not general compiler refinement.
No Rust or cross-backend execution claimed for this slice.

## Dependency-aware scalar parallel copy (candidate optimization)

Preserve the conservative snapshot planner as an oracle. After validating
all destinations, sources, types and uniqueness, eliminate identities.
Drain destinations with no outstanding uses of their original value. Each
removed copy decrements the corresponding source use count. If no ready
destination remains, the residual finite functional graph contains only
disjoint cycles: each remaining destination has at least one incoming use
and the number of remaining edges equals the number of destinations.
Rotate one cycle using a single saved pivot, then reuse that scratch only
after its previous cycle has closed. Mixed scalar kinds require appropriate
scratch representation per cycle. No physical register or memory aliasing
claim is made. Acyclic maps need zero abstract scratch slots; cyclic maps
need one for this algorithm, not a universal hardware lower bound.

Native C reference (retained for reproducibility) executed 235,298 cases
(117,649 six-cell maps in two selection orders), 131,072 acyclic and 104,226
cyclic. Maximum three sequential saves, at most one live scratch; naive
order mutant 187,170 mismatches, omitted pivot snapshot mutant 104,226.
The standalone Rust replay is authored but unexecuted locally; hosted
CI must reproduce that census. Rust #1675 also stages 1,250 compiler
candidate comparisons and targeted mixed-kind/budget regressions.
The two locally executed SMT models passed 10 UNSAT and 7 SAT queries
(Z3 4.13.3.0): concrete symbolic chain/cycle patterns and a four-location
residual degree/ready-source property. Not a general implementation
refinement theorem. No backend execution promotion, guest codegen or
register allocation claim.

## SSA-to-edge copy integration (candidate virtual-location plan)

Rust #1675 now connects the bounded SSA verifier and dependency-aware
parallel copy planner. Group operands by original (predecessor, target)
edge, after validating exact predecessor coverage, scalar types, dominance
and unique IDs. Each SSA ID denotes a distinct virtual location. Actual
source availability follows from SSA; fresh destinations need not have
an old value. Only sources read by a schedule must be initialized.
For an unconditional edge, append the schedule after the original
definitions, before the goto. For a conditional edge with a nonempty
schedule, redirect only that successor through a synthetic block with
the schedule and a goto to the original target. This splits critical
edges and also deliberately splits noncritical conditional edges.
Identity-only bundles require no new block. Keep original block IDs and
record the original edge on synthetic blocks. The condition is evaluated
before any edge copies, even if a loop phi overwrites that condition.
Bound output to at most three times the original block count and 131,072
copy steps. No physical allocation, actual guest instructions or aggregate
storage integration is asserted.

The [bounded symbolic edge model](../formal/define-phi-edge-split-v1.smt2)
was executed locally using Z3 4.13.3.0 (8 UNSAT, 4 SAT). It verifies selected
successor preservation and isolated execution of two fixed copy bundles,
not general CFG transformation or compiler refinement. Two Rust regressions
cover a critical-edge diamond (both condition outcomes) and a conditional
self-loop carrying a swap, including scratch exhaustion and invalid phi
entry rejection. Rust compiler execution remains pending. No backend
parity evidence is promoted.

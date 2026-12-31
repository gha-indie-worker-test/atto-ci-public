# First-class ontologies and semantic guardrails v1

Status: OWNER-APPROVED DESIGN TARGET (2026-12-14); grammar, library names and algorithms below are proposed implementation details. NOT_EXECUTED for guest/compiler support. This is not a claim of complete OWL support or formal certification.

## Scope and composition

Ontologies describe typed domain concepts, stable identities, relationships, classification, facts, constraints, inference and provenance. They complement, never replace, types, ownership, capabilities, effects, schema contracts, actor protocols and transactions. Reuse [schemas/contracts/conforms](schema-contracts-migrations-v1.md), [host permissions](host-permissions-v1.md) and [Theater](../architecture/atto-theater-v1.md); do not invent a second authorization, actor routing, scheduler, supervision or contract engine.

Proposed contextual declaration (not currently accepted guest syntax):

```atto
define ontology AgentDomain as
  entity Agent;
  entity Action;
  entity Resource;
  relation targets(Action, Resource);
  relation proposed(Agent, Action);
  relation validated(Agent, Action);
  invariant validated_action:
    validated(agent, action) implies proposed(agent, action);
end
```

Reconcile exact member, visibility, generic, relation, rule and invariant syntax with existing declaration and contract grammar before frontend admission. Named classes/structs/schemas can explicitly map to concepts; classification is not nominal subtyping, method dispatch, a downcast, or a capability. No implicit runtime conversion, new execution authority or guest code generation from facts. Inferred membership cannot change an object's ownership or sealed state. Explicit constraints/contract witnesses cannot be weakened through ontology extension. Detect unresolved or duplicate identities, ill-typed predicates, inconsistent required constraints, invalid imports and unsupported features before executable IR. Deterministic diagnostics with source spans.

## Semantic profile and representation

The [finite concept source profile](finite-ontology-concepts-v1.md) specifies
an initial export path for nominal entities, relations, constants and facts.

Initial portable profile: finite typed constants, concept hierarchy, typed n-ary relations, positive function-free range-restricted Datalog rules, explicit disjointness and finite snapshot cardinality/shape constraints. Fixed-point inference is least-model saturation over the finite domain, with set semantics (duplicate derivations do not create duplicate facts). No existential rule heads, arbitrary host callbacks, unbounded term construction, recursion through negation, implicit equality of distinct identifiers or network access. Positive recursion is allowed within explicit budgets. Later stratified negation requires a separately specified completeness and stratum contract. Reject unsupported features rather than approximate them. Distinguish an explicitly declared closed predicate on a complete trusted snapshot from an open predicate: absence in an open predicate means UNKNOWN, not FALSE. Distinguish contradiction from unknown; inconsistency never entails arbitrary authorization. A required constraint is satisfied only by a sound positive witness or completed validation in its declared profile. A budget cutoff never certifies a fixed point or absence.

Use a versioned backend-neutral Ontology IR with stable qualified IDs, typed terms, relation signatures, rule and constraint IDs, explicit completeness declarations, provenance, required feature IDs and imports by content digest. Deterministic canonical serialization, explicit identity/term equality, specified numeric and string normalization, domain-separated digest and schema/version pins; source spans and cosmetic ordering are not semantic. No silent identity merging, external reference fetching or executable decorators. Exact hash encoding and meta-schema are subsequent deliverables; do not claim portable digest compatibility until pinned and tested. Strict import rejects lossy or unsupported semantics; projection records every loss and is ineligible for enforcement unless required obligations are independently re-established.

Facts have issuer, scope/tenant, source version, freshness and trust classification. Untrusted agent assertions, tool output, prompts and externally retrieved triples are claims, never authority. A signed claim is not automatically true. Only trusted scoped sources may establish authoritative predicates; provenance includes rule/input identities and must remain verifiable. Separate asserted, derived and verified facts. Unknown issuer, contradictory evidence, revoked issuer, expired evidence, stale generation and incomplete mandatory fact sources fail closed at admission. Rule evaluation is pure, deterministic and side-effect-free; validate cost and input size, bound fact count, rule joins, depth/iterations, memory, CPU and proof size. Report explicit exhaustion/unsupported errors, never silently truncate into success.

## Library layering

- core.ontology (target): typed IDs, borrowed immutable fact/rule views, explicit Truth (True/False/Unknown/Conflict), validation outcomes and bounded caller-buffer validation; no OS, heap allocation, hidden scheduling or implicit I/O.
- alloc.ontology (target): owned fact stores, indexes, bounded fixed-point evaluation, provenance DAGs and immutable snapshots using explicit ownership/allocation and fallible capacity; no OS dependency. No mandatory tracing GC.
- std.ontology (target): scoped registries, authorized evidence ingestion, policy validation, snapshot/version management, audit integration and transactional guarded tool/actor adapters. Integrate with std.theatre (Stage, Director, Ensemble, existing Proxy routing and Runtime). No new supervisor or actor kind required.
- Optional adapters: RDF/RDFS/OWL, SHACL, SPARQL, Datalog dialects, PROV-O, SMT and external knowledge graphs. OWL open-world inference and SHACL validation are distinct; preserve their declared profiles, not an implicit closed-world conversion. No mandatory network, database or full reasoner in core.
- Full Atto target; freestanding targets may implement the core subset with caller-supplied bounds. Atto Mini scope is not decided by this amendment; no new Mini requirement without explicit owner direction.

Sealed full guest AOT uses statically compiled evaluator and finite metadata; loading validated ontology *data* is not runtime source compilation, eval, reflection escalation or executable injection. Unknown profiles fail before IR/admission. No hidden JIT/interpreter fallback for guest code. Actor-owned graphs/snapshots obey Sendable/Serializable and ownership rules; no closures, raw handles, foreign pointers or transferable authority minted from serialization. Do not claim hard real-time bounds or zero process GC without separate evidence.

## Guarded effects and agent integration

Agents may propose arbitrary typed actions; only the trusted execution boundary admits effects. An ontology cannot grant privileges, create a host handle or bypass an explicit deny. Effective admission requires ALL existing permission ceilings, live actor/tenant capability, no matching deny, verified ontology/policy versions, known-valid required semantic obligations and valid temporal/protocol/transaction state. Missing or unknown evidence, conflicts, unsupported rules, timeouts, cancellation before admission and budget exhaustion reject. Separate Valid/Invalid/Indeterminate diagnostic results from effective permit/deny. An optional policy may not disable mandatory authorization. Agents cannot write trusted facts, change enforcement policy, certify themselves or route around mediation. Read-only tools and metadata exports still require applicable capability and scope. Mandatory gates are inside the trusted tool/actor/host boundary, including Proxy calls, direct host calls, queued messages and alternate entrypoints. Existing supervisor CONTROL remains separately authenticated; ontology DATA cannot forge it.

Decision evidence binds canonical action and arguments digest, resource, tenant, principal/actor incarnation, audience, capability/policy/ontology generations, authoritative fact snapshot, protocol/transaction version, issuer, expiry, nonce, and required obligation results. An untrusted proof is only a candidate until checked by a trusted bounded verifier; a valid proof is not a transferable grant. Verify at admission against live authoritative state. Atomic validate-and-admit (or resource-local compare-and-commit with fencing) is required; no check-then-use gap. Consume a one-use receipt atomically with admission, reject replay and cross-scope substitutions. No side effects during inference or validation. If external effects cannot participate in atomic validation, use resource-enforced conditional requests/idempotency and durable outbox where applicable, or reject operations requiring guarantees not available; never promise universal exactly-once. Revocation blocks new admissions and follows existing in-flight retirement semantics. Cancellation or timeout after external admission is indeterminate unless settlement is independently confirmed. Retry cannot mint new authority.

Reuse actor protocol/state-machine verification for temporal safety; ontology predicates do not alone prove liveness, legal transitions or distributed consistency. Reuse existing transaction/fencing mechanisms, not a new consensus system. Typed Ensemble events may convey validated domain facts under explicit publication authorization; membership is not subscription or permission. Director owns supervision and failure policy; an ontology failure is a typed error/denial, not permission to intercept panic. Multi-tenant reasoners and caches must isolate snapshots, scopes, quotas and audit data. Upgrades must authenticate versions, validate migration and invalidate incompatible prior decisions. Record bounded, redacted audit evidence and explicit rejection reasons without leaking protected facts.

## Verification and rollout

Required safety properties: admission implies live independent capability AND no deny AND a verified complete applicable semantic witness; stale/replayed/cross-tenant evidence cannot admit; positive closure is sound and monotonic within a fixed snapshot and budget-complete supported profile; duplicate rule derivations are idempotent; failure/exhaustion produces no admitted effect; validation does not mutate trusted facts. Monotonic inference does not imply monotonic authorization after revocation or policy change. Prove a bounded admission model with nonvacuous countermodels; later verify actual concurrency/commit implementation, inference engine and decoder refinement. Distinguish model proof, host reference execution, frontend tests, guest runtime and hardware/GC evidence.

Register backend-neutral positive/negative cases, pin source/fixture/compiler/artifact identities and independently run all advertised Atto compiler profiles (Java, LLVM, Wasm, Forge, .NET, Rust, Cranelift, JS, self-hosted Atto and applicable HDL/realtime profiles). Unsupported required features must reject explicitly; host tests and skipped/zero-step jobs never count as guest parity. Stage delivery: canonical grammar and IR; shared pure evaluator/reference tests; compiler parse/type/lowering/formatter; library and trusted enforcement integration; adversarial race and resource tests; optional standards adapters. Do not declare universal support until every applicable target has executed evidence.

## Host reference evidence (2026-12-15)

The independent [finite typed closure oracle](../verification/formal/ontology-closure-v1.mjs) enumerates all 512 directed graphs on three vertices and compares positive recursive reachability to Floyd–Warshall. It checks 6,912 membership/monotonicity assertions, 512 permutation comparisons and 10 malformed-input/exhaustion cases. Its work units are abstract logical operations, not physical resource bounds. It accepts already-decoded bounded input and does not verify provenance, permissions, closed-world completeness or distributed commit. It is not an authorization engine. Target registry evidence remains NOT_EXECUTED for guest tests. No backend certification follows from this model.

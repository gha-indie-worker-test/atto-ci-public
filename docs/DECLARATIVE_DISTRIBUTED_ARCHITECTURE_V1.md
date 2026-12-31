# Declarative distributed architecture v1 — conformance plan

**PROPOSED / NOT RATIFIED. Supplemental cases start NOT_EXECUTED; backend results belong only to the canonical ARCH registry.** Companion: [atto-spec #764](https://github.com/atto-lang/atto-spec/pull/764), research [#708](https://github.com/atto-lang/atto-spec/issues/708).

[36 paired target cases](../contracts/declarative-distributed-architecture-v1.json) cover graph safety, typed linking, trust boundaries, deployment refinement, transport failures, ownership, ordering, bounded resources, protocol states, upgrade compatibility, two-tree GitOps planning and evidence integrity. They extend Theater conformance and existing workspace/actor-upgrade contracts, not a replacement suite.

## Host oracle (non-promoting)

Run `node --test tests/declarative-distributed-architecture-v1.test.mjs`. The reference checks registry structure, sorted graph canonicalization (not the final signed encoding), deterministic BFS shortest witnesses, cycle handling, required-gateway bypass, unknown/duplicate IDs and endpoints. It compares BFS with independent transitive closure over all 4096 loop-free directed graphs on four labeled vertices (65536 ordered source/target queries; reflexive reachability included). It is finite reference-model testing, not universal proof, typed IR validation, protocol verification, real guest execution or backend parity. Authoring JS runtime ran the seven check groups against the committed registry; exact-head Node/hosted CI is not yet verified. The revised supplemental registry is structurally checked against the canonical inventory.

## Execution design

- M0: grammar-neutral graph model, canonical encoding golden vectors once approved, independent solver/checker for claims. Verify graph extraction from compiler HIR/MIR, not only hand-authored graphs. Include conservative delegation/broker/dynamic-envelope edges. Unknown authority fails closed.
- M1: a real gateway/order/payment/analytics .atto application with equivalent local and separate-process deployments; start with qualified adapters whose delivery, durability and ordering contracts match. Exercise valid route and forbidden transitive route; inspect actual guest messages and authorization. Fault harness uses explicit virtual time where possible, bounded retries/queues, deterministic seeds, and a real process boundary for transport tests.
- M2: link independently built artifacts (start Java and LLVM where qualified), test directional schema and protocol versions, actual binary digest substitution, trust domains and stale epoch. Add all applicable profiles; restricted targets reject unsupported operations with specific diagnostics. No syntax-only rejection counts for semantic negatives; pair with same-feature positive.
- M3: model partitions, duplicate/reorder, backpressure, restart and upgrades using explicit fairness/queue bounds; compare model traces with runtime. Reuse existing workspace planner and actor-only upgrade API; plan and retirement do not grant deployment permission.
- M4: external cluster adapter only after local/split execution; verify actual observed rollout and cleanup, not merely YAML generation.

## Evidence receipt contract (candidate)

Each case/target/positive-or-negative receipt must pin exact source commit AND tree, fixture digest, compiler source and binary digest, runtime/provider/toolchain/target and profile, semantic/IR version, architecture and deployment digests, artifact identities, run/job IDs and actual executed steps, named scenario, exit/result/diagnostic and raw trace digest. An independent verifier authenticates the evidence; self-asserted JSON is insufficient. Distributed cases additionally identify each process/artifact, transport, injected fault schedule and observed outcomes; ensure child processes and ports are cleaned up. Bounded-model receipts state model hash, checker version, bounds, assumptions and counterexample or finite result, not universal theorem. Distinguish host-model, static, link, guest, distributed and bounded-model evidence. Unsupported is not PASS; missing/zero-step CI is NOT_EXECUTED. Do not update backend status until independently verified actual applicable guest evidence exists.

## Open items

Actual .atto fixtures await grammar and transport review in #764; placeholder syntax is not a test. Full IR and wire format, runtime adapters, solver obligations, evidence verifier integration and cross-backend execution remain outstanding. No deployment or source export is authorized by this draft.

## Reconciliation with main and concurrent architecture work

The existing [architecture-gitops registry](../contracts/architecture-gitops-v1.json) is the canonical architecture parity inventory: 18 ARCH cases across 14 candidate profiles at audit time (main includes #2063). This draft's DA01–36 is a supplemental scenario catalog, not a second readiness ledger; the duplicate profile list has been removed. Preserve canonical ARCH identities/statuses, including rs/rust/wasmtime/mini inventory distinctions. Resolve any native/Wasm alias mappings with the canonical profile owners before promotion. DA01–09, DA17, DA23, DA27–31 and DA33–34 partially overlap ARCH01–18; use the existing canonical fixtures and receipts rather than duplicate guest tests. DA10–16, DA18–22, DA24–26, DA32 and DA35–36 add candidate execution details for capability, resource, fault, upgrade and transport behavior. Final per-case integration requires reviewed mappings and current-main reconciliation. #2067 owns scoped cut certificates, incomplete extraction and existing graph replay; this draft retains only the distinct four-node closed-graph oracle and deployment admission refinement model. Atto-language-specs.md #2 owns complementary actor service fencing, CLI #51/#61 own workspace/build preview and Zed-first orchestration; no competing scheduler, planner, or public CLI implementation is introduced.

## Abstract SMT model (executed locally)

[Model](../formal/deployment-admission-v1.smt2), Git blob `ae9bd21e8a41a40b00d3c45849f8825df187c2e3`, replay: `node formal/check-deployment-admission-v1.mjs` with Z3 CLI on PATH. Local Z3 4.13.3.0 shared library evaluated the exact model bytes: six UNSAT violation queries, two SAT positive/nonvacuity queries, eight SAT weakened-guard counterexample queries. Remote model blob was read back and matched the executed blob. This proves the stated abstract integer predicates for the modeled atomic two-unit reservation, not machine implementation, product-cost computation, concurrent physical deployment, authentication, or transport behavior. Transport capabilities are abstract directional Booleans, not a broker qualification; ordering scopes and retry/durability implementations require separate evidence. No guest or profile promotion. Node replay CLI and hosted CI remain unverified.

### Replay hardening

The supplemental catalog has no backend profile list or per-backend results; it delegates that authority to the canonical ARCH registry. The host test checks that boundary with six malformed catalog controls. The SMT driver additionally mutates ten exact guard definitions (including denial atomicity, authorization, epoch, capacity and transport refinement) and rejects seven malformed solver transcripts. These are proposed host checks until actual execution is recorded.

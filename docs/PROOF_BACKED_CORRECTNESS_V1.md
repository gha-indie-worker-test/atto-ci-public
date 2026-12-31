# Proof-backed correctness conformance plan v1

Status: DRAFT / ALL PROFILES NOT_EXECUTED. AI-assisted: OpenAI ChatGPT, 2026-12-27. These are test designs, not executable fixtures or evidence. Syntax must be pinned after spec approval. Companion requirement IDs PC01–PC18 in atto-spec proposal.

## Paired test catalog
Each row specifies a positive control and a semantic negative. For negatives, require typed diagnostic or specified safe runtime failure, never a parser rejection or crash as evidence. UNKNOWN is acceptable only as an explicit unproven result, not as positive support.

| ID | Requirement | Positive control | Negative / mutation |
|---|---|---|---|
| PB01 | PC01–03 | live initialized aligned access | stale generation / uninitialized read |
| PB02 | PC03 | in-bounds disjoint symbolic indices | equal indices |
| PB03 | PC03 | adjacent half-open regions | overlapping byte ranges |
| PB04 | PC03 | checked offset calculation | integer wrap / fabricated provenance |
| PB05 | PC04 | move then use destination | use moved source |
| PB06 | PC04 | shallow copy with readers only | write while reader live |
| PB07 | PC04 | deep copy independent mutation | falsely aliased deep copy |
| PB08 | PC04 | partial init cleanup | drop uninitialized field |
| PB09 | PC05 | complementary stable conditions | mutate condition between branches |
| PB10 | PC05 | loop invariant maintains disjointness | invariant fails on backedge |
| PB11 | PC05 | child reborrow ends before parent use | parent writes while child active |
| PB12 | PC06 | caller establishes precondition | missing caller fact |
| PB13 | PC06 | postcondition and frame hold | hidden mutation outside footprint |
| PB14 | PC06 | checked runtime guard with safe failure | unchecked guard bypass |
| PB15 | PC07 | explicit suspends declaration | hidden suspension through callback |
| PB16 | PC07 | exactly-once callback | zero/two invocations on modeled path |
| PB17 | PC07 | nonescaping borrowed capture | escaping capture after lifetime |
| PB18 | PC08 | closed transferable graph | sender-local borrowed edge |
| PB19 | PC09 | successful enqueue transfers authority | sender retains mutable authority |
| PB20 | PC09 | failed enqueue recovers once | duplicate recovery after ACK loss |
| PB21 | PC09 | receiver death retires mailbox payload | double retirement |
| PB22 | PC10 | authorized validated guest handle | forged or stale handle |
| PB23 | PC10 | trusted actor outside TenantVM | incorrectly assume all actors isolated by VM |
| PB24 | PC10 | quota-checked admission | unauthorized host pointer crossing |
| PB25 | PC11 | cancellation cleanup once | double cleanup after resume |
| PB26 | PC11 | loan valid across suspension | conflicting access during suspension |
| PB27 | PC12 | portable checkpoint graph | ephemeral pointer in snapshot |
| PB28 | PC12 | migration fences old epoch | stale primary writes |
| PB29 | PC12 | crash recovery idempotent | duplicate external effect without sink contract |
| PB30 | PC12 | upgrade preserves invariant | incompatible state schema |
| PB31 | PC13 | valid certificate and reconstructed theorem | forged weaker theorem |
| PB32 | PC13 | correct semantic and dependency hashes | stale certificate after edit |
| PB33 | PC13 | checked solver certificate | fabricated UNSAT or timeout promoted |
| PB34 | PC14 | validated lowering preserves behavior | optimizer removes necessary guard |
| PB35 | PC14 | exact executable digest bound | swap executable after verification |
| PB36 | PC15 | clean/incremental agree | changed transitive contract ignored |
| PB37 | PC15 | diagnostics match current revision | stale asynchronous proof published |
| PB38 | PC16 | UNKNOWN distinct from REFUTED | timeout reported as counterexample |
| PB39 | PC17 | approved assumption ledger | undeclared axiom / proof bypass |
| PB40 | PC18 | nonescaping stack region reclaimed | escaped stack reference |
| PB41 | PC18 | promotion preserves identity and lifetime | relocation invalidates live reference |
| PB42 | PC02 | safety theorem with explicit OOM outcome | claim termination from memory safety |

## Evidence protocol
For each case, pin canonical source bytes and SHA, spec version, expected semantic result, compiler repository/tree/head, target triple, runtime/ABI version, flags, obligation and proof hashes, checker version, assumptions, exact AOT artifact digest, executed command, exit/result, authenticated CI run/job/step, and positive control. For proof-only cases include actual independent checker execution; distinguish host oracle from guest. For negatives verify no inadmissible artifact is produced or executed. For runtime fault tests inject at specified transition boundaries and capture ownership/cleanup traces. Test scheduler interleavings in single-thread guest and multithread guest profiles separately where supported. Crash tests need durable store and fault model; bounded model exploration is not a general theorem.

## Qualification matrix
Java, Rust native, Rust Wasm, LLVM, .NET, Cranelift, JS, Forge, Wasmtime and additional approved compiler profiles: all NOT_EXECUTED for PB01–PB42. Do not infer guest AOT from host compilation or zero GC from absence of observed collections. Status vocabulary: NOT_IMPLEMENTED, NOT_EXECUTED, UNSUPPORTED, PARTIAL, FAILED, VERIFIED. VERIFIED requires exact scope and independently authenticated evidence; no aggregation hides a failed or missing lane.

## Performance and adversarial suites
Measure cold/warm p50/p95/p99 for local edits, dependency edits, proof cache invalidation and small AOT rebuilds. Report hardware, workload, versions, solver budgets, cache hits and memory. Differentially compare clean/incremental obligations and decisions; mutate proofs, manifests, targets, axioms, source and executable digests. Validate counterexamples against semantics. Fuzz checker inputs and resource limits; fail closed on malformed evidence. Compare Rust safe alternatives and equivalent contracts rather than syntactic acceptance alone.

## Next deliverables
Generate machine-readable registry and canonical .atto fixture pairs only after syntax/semantic approval; add Rust tooling for registry integrity and independent checker adapters. Execute first vertical slice on real compiler, then cross-backend qualification. Related conformance #2414 semantic debugger and spec #1062, #758, #761 need integration review. Zero-step/no-runner CI remains NOT_EXECUTED; authorized private mirror only under org export policy. No tests were run by this documentation proposal.

# Independent proof receipt adversarial qualification
DRAFT / NOT_EXECUTED. AI-assisted OpenAI ChatGPT. Extends PB01–PB42 with TR01–TR12 from spec independent-proof-receipts-v1.md. Each row is a test design, not executed evidence.

| ID | Requirement | Positive control | Negative mutation |
|---|---|---|---|
| TRC01 | TR01 | conventional safe borrow | unsafe accepted by proof bypass |
| TRC02 | TR02 | scoped MIR claim | label MIR theorem executable proof |
| TRC03 | TR03 | reconstructed obligation | weaker emitter-supplied theorem |
| TRC04 | TR03 | checked overflow/provenance | omit wraparound or generation |
| TRC05 | TR04 | equivalent counterexample encoding | valid UNSAT proof of unrelated CNF |
| TRC06 | TR04 | correct gate mapping | flip gate polarity or omit constraint |
| TRC07 | TR05 | valid RUP empty-clause proof | invalid unit propagation |
| TRC08 | TR05 | supported LRAT hints | invalid/deleted clause reference |
| TRC09 | TR05 | supported proof rule | unsupported RAT/theory rule |
| TRC10 | TR05 | checked SAT witness | witness violates original semantics |
| TRC11 | TR06 | canonical receipt | duplicate fields/noncanonical bytes |
| TRC12 | TR06 | correct digest and target | substituted MIR or target |
| TRC13 | TR06 | complete assumption ledger | hidden axiom |
| TRC14 | TR06 | offline content-addressed bundle | missing or altered certificate |
| TRC15 | TR07 | independent replay agreement | deliberately mutated checker disagreement |
| TRC16 | TR08 | bounded valid input | oversized clause/literal or integer overflow |
| TRC17 | TR08 | sufficient caller workspace | exhausted workspace reported success |
| TRC18 | TR08 | inert receipt data | executable payload or network dependency |
| TRC19 | TR09 | reviewed exact kernel SHA | stale review or fabricated attestation |
| TRC20 | TR10 | matching transitive dependencies | stale receipt after contract edit |
| TRC21 | TR10 | current checker policy | revoked checker version |
| TRC22 | TR10 | exact artifact verified and loaded | artifact swapped after check |
| TRC23 | TR11 | timeout UNKNOWN | timeout promoted to PROVEN |
| TRC24 | TR11 | scoped safety result | infer liveness or crash safety |
| TRC25 | TR12 | actor transfer receipt | replay against different actor epoch |
| TRC26 | TR12 | explicit TenantVM capability | stale/forged capability |
| TRC27 | TR12 | domain-specific circuit equivalence | use classical Boolean proof for unsupported quantum model |
| TRC28 | TR12 | explicit suspension/effect contract | proof hides function coloring |

Evidence: pin exact source/MIR/encoding/certificate/artifact bytes and digests, checker and solver versions, semantic policy, assumption ledger, expected result, actual command/exit, resource budgets and authenticated stepful CI. Independent checker replay must not call compiler or solver. Cross-check Rust and Lean implementations; optional C11 profile pending tooling approval. Differential fuzzing and mutation tests do not replace soundness theorem. Separate proof-only, host, guest and AOT evidence. All backend and checker profiles NOT_EXECUTED. Zero-step CI is NOT_EXECUTED. No executable fixtures or implementation in this document.

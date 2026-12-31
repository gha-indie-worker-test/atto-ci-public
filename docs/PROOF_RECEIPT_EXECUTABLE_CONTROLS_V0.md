# Proof receipt executable controls v0
AI-assisted OpenAI ChatGPT. Companion to #2422 and atto-formal-verification #160. Host controls are not guest conformance.
| Control | Expected | Host test |
|---|---|---|
| Valid RUP contradiction | UNSAT of supplied CNF | valid |
| Satisfiable replacement CNF | reject | unrelated_satisfiable_cnf |
| Artifact context mismatch | reject | wrong_artifact |
| Truncated proof | reject | truncated |
| Trailing proof bytes | reject | trailing |
| Excessive clause count | reject | excessive |
| Each of eight context fields altered | reject | every_context_field_bound |

## Bound finite-region receipt controls

The host experiment `experiments/disjoint_bound_receipt_v0.rs` on [formal-verification #160, exact head 5c5133f](https://github.com/atto-lang/atto-formal-verification/commit/5c5133f4ed6cb84188b8477789c0a3b4533e624d) independently reconstructs the existential shared-byte CNF from a trusted range record and hashes the supplied actual source, MIR, target, artifact, range, canonical CNF, fixed semantics and assumptions. It receives no producer-supplied CNF or expected digests.

| Host control | Expected | Test |
|---|---|---|
| SHA-256 known vector and domain separation | exact digest, separate domains | known_sha256_and_domain_separation |
| Adjacent half-open ranges | accept | touching_ranges_accept |
| Mutated actual source, MIR, target, artifact or range | reject | stale_receipts_and_changed_bytes_fail |
| Unrelated valid UNSAT RUP proof, even with recomputed correct context for overlapping ranges | reject | unrelated_unsat_proof_with_correct_context_fails |
| Invalid or oversized range | reject | invalid_and_oversized_ranges_rejected |
| Exhausted verifier fuel | reject | zero_fuel_fails_closed |
| 1,596 concrete finite range-pair cases including empty ranges | direct overlap oracle agrees with CNF SAT and RUP acceptance | exhaustive_small_range_model |

Host evidence: [run 52194311315](https://github.com/atto-lang/atto-formal-verification/actions/runs/52194311315), job 161401071604: exact-head checkout and actual execution step succeeded; 6, 23 and 30 tests passed in three binaries (nested test modules repeat, not 59 distinct tests). This is HOST_MODEL evidence only. All AOT guest, platform, package and production rows remain NOT_EXECUTED.

Trust boundary: the selected range record and input bytes must come from an independent trusted caller. Identity binding does not prove those bytes correspond to one another, that a compiler correctly extracted the ranges, or that pointers refer to one live allocation. SHA-256 currently uses trusted Linux `/usr/bin/sha256sum`; the encoding and RUP implementation are not formally verified. Offline replay need not invoke a compiler or solver. No new normative syntax.

## Integration candidates

- [Formal #149](https://github.com/atto-lang/atto-formal-verification/pull/149) is complementary: Lean split lemmas, SMT queries and retirement obligations for richer lifetimes. Align the range semantics and reuse its definitions in the encoder-correctness proof; do not infer lifetime safety from concrete range disjointness.
- Legacy [#187](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/187) uses source/blob/query/solver hashes and SAT/UNSAT mutation controls but reruns Z3; retain its source and provenance checks while keeping solver-independent certificate replay distinct.
- Legacy [#588](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/588), [#591](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/591) and [#599](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/599) cover promotion-stage adversarial cases, backend binding/zero-step semantics and duplicate JSON keys respectively; these are separate controls at the conformance ingestion boundary, not substitutes for proof replay. Preserve and reconcile these controls before merging or migrating. This is a targeted overlap triage, not a complete migration or merge audit.

Next: derive the obligation from actual compiler output with independently validated extraction, prove encoding soundness, pin checker identity and policy, independently authenticate source/build provenance, and validate full transitive package receipts against the consumer's lockfile, dependency identities, required property set and target. Never promote a guest or package row based on this host model.

## Package closure host controls (APB0)

[Formal #160](https://github.com/atto-lang/atto-formal-verification/pull/160), exact head b716a3cefe2ec1e26ad4d6416630c9f0d6a24add, [run 52198315587](https://github.com/atto-lang/atto-formal-verification/actions/runs/52198315587), job 161413986779: 41 tests in package executable (11 new package-specific); 6/23/30 tests in other executables. Tests actually ran. All are HOST_MODEL, not actual package-manager/guest/target qualification.

| Control | Expected | Host test |
|---|---|---|
| Canonical shared-leaf diamond | four nodes checked, deterministic bytes | checks_transitive_diamond_once_per_node |
| Substituted payload plus fresh attacker receipt | reject against consumer lock | substituted_payload_even_with_fresh_attacker_receipt |
| Changed version/name/build/target/artifact | reject | exact_version_name_build_target_and_artifact_changes_rejected |
| Stale policy epoch even with rewritten header | reject | stale_policy_even_if_header_rewritten |
| Unsupported/empty property policy | reject | unsupported_consumer_requirements_fail_closed |
| Omitted dependency, duplicate/cyclic/unreachable/noncanonical graph | reject | omitted_dependency_duplicate_cycle_and_unreachable_node_rejected |
| Transitive edge change | reject | changed_transitive_edge_rejected_even_if_all_nodes_reachable |
| Valid unrelated UNSAT proof for overlapping leaf | reject | unrelated_unsat_at_leaf_rejected_even_with_fresh_manifest |
| Old root proof under upgraded transitive graph | reject | stale_root_receipt_after_transitive_upgrade_rejected |
| Truncation, trailing, count and length mutation | reject | truncated_trailing_count_and_length_mutations_rejected |
| Resource/identity limits | reject | resource_and_identity_limits |

C11 independent replay and Lean abstract encoding lemma are now proposed in formal #160; require stepful exact-head evidence separately. C11 expected context vectors are trusted independently derived test inputs, not a second hash/lock resolver. Real package rows remain NOT_EXECUTED: actual package manager lock snapshot and archive, imported contracts, build-time/native dependencies, actual compiler-derived typed region/ownership MIR, linked AOT guest, backend refinement/translation validation and hardware/environment assumptions. Targeted overlap: source.rs #987 (package and ownership integration), common-source #180 (package-qualified identity), index.rs #43 (freshness/index evidence—not proof admission). Preserve separate provenance controls. No new normative syntax or promotion.

Exact-head follow-up: [formal-verification run 52332112865](https://github.com/atto-lang/atto-formal-verification/actions/runs/52332112865) at 6ba2fc8f36ce5b8467c8fa31cbb865858f6273ee passed both jobs with executed steps. Rust 6/23/30/42 tests, including 12 package-specific. C11 independent replay passed 1,596 finite range cases, malformed/context controls, shared Rust APB0 diamond acceptance and overlapping-leaf rejection, and ASan/UBSan self-tests (leak detection disabled). Lean 4.19.0 checked sat_iff_overlap and unsat_excludes_overlap with no axioms reported. These are host and abstract-model evidence, not package-manager/guest qualification, source-to-MIR refinement, byte parser verification or general RUP soundness.

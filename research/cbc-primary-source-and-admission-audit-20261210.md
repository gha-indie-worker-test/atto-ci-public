# CBC primary-source and admission audit (2026-12-10)

Status: DRAFT / research validation and proposed integration gates. Scope: #631, #633–636, #641–643, website #320–323; issues #637–640. No edits to those PRs. This is a companion to #641, not a competing initiative registry. No implementation claim.

## Primary-source findings

The following is a source-level check, not independent execution of the external compilers. URLs may change; pin repository revisions and archived publication versions before claiming reproducibility.

| Claim | Source and disposition | Required wording or follow-up |
|---|---|---|
| 72 machine-author languages, 57 in 2026 | [OpenIE Reality Code Engine, convergence observation](https://research.openie.dev/papers/rce/), §3.7 vicinity, reports survey sweeps on October 24, 2026; annual bins 3, 10, 57 sum to 70 rather than 72. | ATTRIBUTE / INCONSISTENT. Do not silently repair counts or describe this as a census of the entire industry. Reconcile the two missing entries against working note 5, reference 189; withhold aggregate comparison until reconciled. |
| DafnyCOMP 2% | [ICLR 2026 proceedings abstract](https://proceedings.iclr.cc/paper_files/paper/2026/hash/c04d37be05ba74419d2d5705972a9d64-Abstract-Conference.html) reports best evaluated model at 2% Pass@8 on chain subset; benchmark has 300 chain and 100 non-chain DAG programs, each 2–5 functions. | SUPPORTED AS REPORTED. Not a universal AI coding success rate, not an AttoLang comparison, not proof that all models fail. Preserve subset, budget and metric. |
| Truss reusable contract/provider certificates | [Project README](https://github.com/finiteloop/truss) describes separate providers, package.proof reuse, and translation/linking assurance. | PROJECT-REPORTED. Independent proof replay, checker trust and supported language scope not audited. Avoid asserting verified compilation generally or a performance advantage. |
| Djinnlang specs and Dafny | [Original record](https://arxiv.org/abs/2609.23954) not directly retrievable in this check; [indexed abstract](https://arxiv.science/abs/2609.23954) describes translator, LLM synthesis and Dafny verification; dated September 21, 2026. | ABSTRACT-ONLY. Direct paper and artifact review pending; distinguish existence, uniqueness, termination and allowed nondeterminism. |
| Zero graph-native authoring | [Project README](https://github.com/vercel-labs/zerolang) describes graph-first packages, checked patches, stale-hash rejection and text projection. | PROJECT-REPORTED. Preserve experimental warning; no claim of complete formal proof or safe production use. |
| Vera speculative proof-aware LSP | [Project documentation](https://veralang.dev/) describes warm Z3 sessions and speculative edit/proof-delta methods. | PROJECT-REPORTED. Verify exact version, removed obligations, runtime fallback and solver semantics before comparison. |
| Vow release 0.3.0 | [Official release notes](https://vow-lang.com/) dated July 16, 2026 describe failed verification blocking builds and vacuity checks. | PROJECT-REPORTED. Bounded ESBMC results do not imply universal proof; Atto checked default remains unchanged. |
| MoonBit 0.9 date | [Official release](https://www.moonbitlang.com/updates/2026/04/07/index) is April 7, not April 8 as in the captures; introduces proof support with an explicit unbounded integer assumption in the example. [Current docs](https://docs.moonbitlang.com/en/latest/language/verification.html) label verification experimental. | DATE CORRECTION / PROJECT-REPORTED. Do not assume machine-integer equivalence. |

Remaining survey entries, dates, authorship and industry-comment counts have not been independently checked. The 17-language list and top-eight ranking are editorial selection, not a comparative experiment. Track these under #637, rather than create duplicate project-research work.

## Audit of the draft set

| Draft | Gap / disposition |
|---|---|
| #631 | Preserve authoritative CBC01–20 meanings; preserve gradual verification and existing affine VC scope. Separate proof, admission and artifact qualification. |
| #633 | Source qualifiers above; preserve uncertain dates/counts as research claims only. |
| #634 | #641 maps evidence and IDs; command names are provisional. No CLI/MCP permission changes or write access implied by query capability. |
| #635 | #641 corrects stdlib/evidence IDs; #642/#643 separate domain math from implementation. Package certificates must bind complete dependencies and independently expected obligations. |
| #636 | Candidate owner map, not proof of repo implementation or authority. Do not create repositories until #639 resolves ownership. |
| #641 | Ranked survey preserved; source dispositions in this note supersede its pending research statuses only when reviewed. |
| #642/#643 | Scalar mathematical relation checked separately from atomicity, rollback, effects and durability. No guest proof or transaction guarantee. |
| website #320/#321/#322/#323 | Existing 68-paper baseline; numbering decision unresolved. Inventory guard is complementary to existing rendered checks, not a deployment claim. |

## Proposed cross-cutting admission checklist (not a new evidence wire schema)

- Separate axes: obligation outcome (proved/disproved/unknown/unsupported), method and scope (deduction/bounded/test/runtime), execution state (not executed vs actual execution), provenance/authority (assumed vs independently validated), and profile (checked/report/require/certify). Do not map them to a single ordered maturity number or count a runtime assertion as proof. Reuse the evidence contract in #631 and main gradual-verification-v1.
- Proof-aware edits must distinguish deleted/changed/new obligations from unchanged obligations; an agent removing a contract or narrowing preconditions cannot improve proof coverage by shrinking the denominator. Require reviewed intent changes and fresh invalidation over reverse dependencies; stale snapshot edits must fail atomically.
- Benchmarks under CBC20 should pin model, prompt, tool versions, task, held-out oracle, trial count and budget. Report all attempted tasks including compile failures and timeouts; disclose denominators and uncertainty; keep latency, token costs, proof outcomes and guest observations separate. No comparative ranking from the survey alone.
- Verification failure policy: strict required obligations block admission on absent proof, unknown, timeout or unsupported. Ordinary checked programs retain mandated checks; report mode cannot downgrade inherited requirements. No optimization elision based on a self-reported solver outcome.
- Repository publication: source citation review, independently authorized changes, exact-head material tests, separate rendered-build and deployment receipts. No private-source export merely to obtain CI minutes. Hold labels remain until the owner authorizes promotion.
- Prior work: #271, #424/#425, #455, #579/#582/#583 and AttoIndex #3/#4/#7 are dependencies. Resolve existing IR and evidence semantics before introducing any schema, endpoint or new repository.

No external artifact execution, compiler parity, exact-head CI or publication qualification is asserted by this audit.

# Survey traceability and initiative-ID reconciliation

Status: DRAFT / RESEARCH FOLLOW-UP. No source grammar, implementation, or proof claim. This is additive to [RFC #631](https://github.com/atto-lang/atto-spec/pull/631), [#633](https://github.com/atto-lang/atto-spec/pull/633), [#634](https://github.com/atto-lang/atto-spec/pull/634), [#635](https://github.com/atto-lang/atto-spec/pull/635), [#636](https://github.com/atto-lang/atto-spec/pull/636). Source: [December 10 survey](https://chatgpt.com/share/6b1b13be-c4e8-83e8-8b05-c8e1b673b477), also reviewed as the supplied pasted Markdown. Survey assertions remain unverified.

## 1. Preserve the original fifteen-feature priority ranking

The captures preserve a quarterly sequence but not the source's distinct ranked list. Rank is research preference, not a commitment or dependency ordering. Use the initiative IDs in #631, not similarly named older identifiers.

| Rank | Feature | Inspiration in survey | RFC #631 IDs |
|---|---|---|---|
| 1 | Refinement types | Sigil, Dafny | CBC01 |
| 2 | Compile-time function contracts | Vera, Vow | CBC02, CBC06 |
| 3 | Proof-carrying packages | Truss | CBC09 |
| 4 | Contract quality | Vow | CBC07 |
| 5 | Semantic graph editing | Zero | CBC11, CBC12 |
| 6 | Typed AST authoring via MCP | Edict | CBC12, CBC13 |
| 7 | Specification-only functions | Djinnlang | CBC08 |
| 8 | Incremental proof-aware LSP | Vera | CBC14 |
| 9 | Verified actor protocols and state machines | Session types, Pony | CBC04, CBC16 |
| 10 | Cross-backend proof certificates | Truss, verified compilation | CBC09, CBC19 |
| 11 | Complexity and resource budgets | Resource-aware types | CBC05 |
| 12 | Canonical agent-facing syntax | Sigil | CBC13 |
| 13 | Counterexample generation | Vow, Z3 | CBC06, CBC10 |
| 14 | Distributed workflows | TLA+, model checking | CBC17 |
| 15 | Semantic merge | Zero | CBC15 |

## 2. Discrepancy register (do not silently renumber)

| Existing capture | Meaning written there | Correct #631 mapping |
|---|---|---|
| #634 §3 and #635 §1 | CBC04 proof-binding invalidation | CBC14 incremental invalidation; CBC09 package binding. CBC04 is affine typestate. |
| #635 §2 | CBC05 collections/maps/strings/numbers/time/filesystem/serialization | CBC18 verified stdlib; CBC05 resource budgets are orthogonal. |
| #635 §2 | CBC10 parser combinators/state machines/graph traversal | CBC18 stdlib; CBC04/CBC16 where state/protocol semantics apply. CBC10 is counterexamples/repair. |
| #635 §3 | CBC14/16 proof-aware LSP | CBC14 incremental proof invalidation; CBC16 only for actor-specific obligations. |
| #634 commands | CBC14/16 incremental verification and proof diff | CBC14 general invalidation; CBC15 integration, CBC16 only actor-specific. |
| #634/#640 Q4 | CBC09, CBC05 verified stdlib growth | CBC09, CBC18, with CBC05 for resource budgets. |
| #634 evidence vocabulary | seven labels | #631 adds DISPROVED and UNSUPPORTED; UNKNOWN is not necessarily absence of evidence. NOT_EXECUTED is an execution state, not proof. |

The already-main charter [correctness-by-construction-v1](../proposals/correctness-by-construction-v1.md) uses hyphenated CBC-01 through CBC-06 for phase obligations; these are a separate namespace, not aliases for the twenty initiative IDs. The [gradual verification proposal](../proposals/gradual-verification-v1.md) preserves mandatory baseline safety with checked/report/require/certify policy. Vow's strict approach is research inspiration, not a mandate to require all proofs in all AttoLang builds.

## 3. Coverage of the full survey

The landscape, tooling commands, correctness levels, positioning and repo candidates are already captured by #633–636. The ranked priorities above and the transactional transfer example in the survey are distinct omissions; the latter is a separate follow-up candidate, not an alternate scalar withdrawal implementation. The survey's domain-specification fan-out (implementation, tests, proofs, assertions, docs and conformance) requires a shared immutable contract identity; each output needs separate evidence. Do not infer verification from generated docs or a generated test.

The original source links also include [Truss announcement discussion](https://news.ycombinator.com/item?id=50733838) and [MoonBit 0.9 announcement](https://www.moonbitlang.com/blog/moonbit-0-9-release); these are source pointers, not independently checked results. The reported 72/57 language census and DafnyCOMP 2% result require primary publication, dataset, model/budget and date verification before external quantitative claims. Track under [#637](https://github.com/atto-lang/atto-spec/issues/637). No invented citations or comparative score.

## 4. Review and promotion

Reconcile #638–640 against this crosswalk; keep older drafts intact until the owner decides. Use #271, #424/#425, #455, #579/#582/#583 and AttoIndex [#3](https://github.com/atto-lang/atto-index.rs/issues/3), [#4](https://github.com/atto-lang/atto-index.rs/issues/4), [#7](https://github.com/atto-lang/atto-index.rs/issues/7) rather than introducing new grammar, verifier or index protocols. Require exact-current-head checks before adoption. All implementation evidence NOT_EXECUTED in this note.

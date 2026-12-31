# Shared IR and pass receipt qualification
DRAFT / NOT_EXECUTED. AI-assisted ChatGPT. IRV01–07 companion.
| ID | Positive | Negative |
|---|---|---|
| IRVC01 | canonical typed MIR roundtrip | semantic field dropped |
| IRVC02 | explicit effect preservation | hidden suspension |
| IRVC03 | correct ownership lowering | premature free |
| IRVC04 | actor transfer refinement | stale sender authority |
| IRVC05 | checked arithmetic optimization | overflow/trap removed |
| IRVC06 | valid pass certificate | unrelated valid theorem |
| IRVC07 | adjacent receipt hashes match | substituted intermediate IR |
| IRVC08 | compatible assumption composition | stronger hidden precondition |
| IRVC09 | offline replay | solver/network required |
| IRVC10 | independently checked encoding | omitted counterexample constraint |
| IRVC11 | oracle agrees with semantics | reference bug copied by backend |
| IRVC12 | differential backend disagreement diagnosed | majority vote treated as proof |
| IRVC13 | final package/artifact binding | linked binary substituted |
| IRVC14 | unsupported proof reported honestly | unknown promoted to verified |
| IRVC15 | exact-head stepful target qualification | zero-step CI counted as pass |
Evidence: source, typed IR, pass identity, semantics, assumptions, certificates, checker, target and artifact digests; actual commands and exit status. All designs NOT_EXECUTED; no compiler freeze, promotion or implementation claimed.

# Agent-native whitepaper editorial reconciliation

Status: DRAFT decision record; no publication or renumbering authorized. This is a new document only. Preserve [#320](https://github.com/atto-lang/atto-lang.github.io/pull/320) and [#321](https://github.com/atto-lang/atto-lang.github.io/pull/321) as-is.

## Current baseline and actual collision

At inspection, main was 85ddec0638d0567eb5850e85c96f771bba0d3262. [Current README](../whitepapers/README.md) lists a **68-paper candidate collection**, deployment unverified; [current checker](../scripts/check-whitepapers.mjs) asserts 68 distinct paper numbers and inventories papers 01–68 (16 is standalone HTML). Paper 12 is already [The AttoLang Standard Library](../whitepapers/12-standard-library.md), 13 is compile-time programming, 14 browser, 15 mobile/desktop. The earlier 11-paper published receipt is a historical deployment, not the current candidate inventory.

#320 (e166cb489211123c44aa11f4cd6ddd1db8aea447) and #321 (500af045b58e86142e39458707721f22a1c2bd1c) each claim number 12. Contrary to shorthand in their discussions, their literal Markdown paths and SVG paths are distinct:
- #320: 12-emerging-agent-languages.md and 12-agent-verification-pipeline.svg.
- #321: 12-agent-native-programming.md and 12-agent-correctness.svg.

Their numeric slot, landing page, editorial catalog and source checker collide; #321 also changes the rendered-build checker and status file. Both compare 16 commits behind main at inspection. Applying their 11-to-12 collection changes to the 68-paper candidate can erase or mislabel the expanded series. Passing an older 12-paper checker is not a current-main validation.

## Editorial choices (owner decision, not taken here)

| Option | Implication |
|---|---|
| One combined follow-up, candidate number 69 | Preserve both drafts' unique research; avoid altering existing URLs; reconcile overlap with papers 30, 44, 45 and 53. |
| Two complementary follow-ups, candidate numbers 69 and 70 | Keep landscape and methods distinct; avoid duplicate introductions, rankings and claims. |
| Unnumbered research supplement | Preserve 68-paper catalog; explicitly define navigation and check rules for supplements. |
| Original 12/13 renumbering | Would require migrating existing published/candidate references, figures, index and checks. Do not undertake without an explicit migration decision. |

No number is reserved by this decision record. Retain unique content from #320 (formal baselines, falsifiable benchmarks, limitations and acceptance criteria) and #321 (17-language landscape, eight levels of correctness, survey ranking and positioning). Compare [30](../whitepapers/30-correct-by-construction.md), [44](../whitepapers/44-ai-assisted-engineering.md), [45](../whitepapers/45-semantic-indexing.md), [53](../whitepapers/53-atto-index-rs.md) and atto-spec [#631](https://github.com/atto-lang/atto-spec/pull/631), [#633–636](https://github.com/atto-lang/atto-spec/pull/633). The 72/57 census, dates and benchmark numbers require primary-source qualification; public claims must not imply backend completeness or current deployment.

## Acceptance after an editorial decision

1. Rebase a *new* integration branch from exact current main; preserve all 68 existing paper numbers and URLs unless a migration is expressly chosen. Inventory every numbered Markdown/HTML source (not only hard-coded lists); reject duplicate numeric prefixes, missing catalog entries, duplicate permalinks, missing figures and broken links. Negative controls: add a second 12 file with a different slug; add an unlisted numbered source; duplicate a permalink; remove one existing landing entry. Existing count-only checks are insufficient if orphaned sources are not enumerated.
2. Integrate the chosen number(s) across README, STATUS, AUDIT, landing, figures and both check scripts without regressing the 68-paper coverage. Use accessible figures and unique canonical URLs.
3. Run exact-head source checker, actual Jekyll build and rendered-output checker with nonzero material steps. Compare prior inventory and rendered routes. Record deployment separately; a draft/merge alone is not publication.
4. Keep #320 and #321 unchanged unless owner later authorizes a disposition. No unapproved edits, rebase, merge, publication or renumbering in this PR.

This document is an editorial proposal and baseline inspection, not an executed build or deployment receipt.

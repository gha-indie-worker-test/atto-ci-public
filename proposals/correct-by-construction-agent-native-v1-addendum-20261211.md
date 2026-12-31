# Addendum — audit 2026-12-11 of RFC #631 (CBC01–CBC20)

Status: DRAFT. Append-only follow-up to the merged [RFC #631](https://github.com/atto-lang/atto-spec/pull/631) (`correct-by-construction-agent-native-v1.md`). That file is not edited; this addendum records audit findings for owner review.

## 1. Coverage of the source research conversation

The following pieces of the source conversation were not in #631 itself. They have since landed:

| Piece | Landed in |
|---|---|
| Language landscape survey (Truss, Djinnlang, Zero, Vera, Vow, Edict, Sigil, MoonBit, …) | #633, `research/agent-native-language-landscape-20261210.md` |
| Eight-level correctness ladder; language generations; competitive-positioning table | #633 §5–§7 |
| `atto inspect` / `prove` / `synthesize` … toolchain command surface | #634 |
| Verified stdlib and semantic-editing captures | #635 |
| Repository ownership map | #636 |

**Still missing: hot swap and hot upgrade.** Neither #631 nor #633–#636 assign a CBC ID to upgrades, although chapter 27 §3, #660, #662, #663 and #664 specify the runtime side. The companion proposal [`cbc-verified-hot-upgrade-v1.md`](cbc-verified-hot-upgrade-v1.md) adds **CBC21 — verified hot upgrade**.

## 2. Findings for owner decision

1. **Evidence-status vocabulary.** #631 lists nine statuses: PROVEN, BOUNDED_VERIFIED, TESTED, RUNTIME_ENFORCED, ASSUMED, UNKNOWN, DISPROVED, UNSUPPORTED, NOT_EXECUTED. The source conversation listed seven; DISPROVED and UNSUPPORTED were added. Recommendation: keep all nine. DISPROVED (a checked counterexample) and UNSUPPORTED (the profile or backend cannot express the obligation) are distinct from UNKNOWN, and collapsing them would inflate status. The conformance registry (`contracts/cbc-agent-native-v1.json`) should be checked to use the same nine names.
2. **`old(...)` snapshots.** CBC02 lists `old` snapshots, but the first vertical slice uses only requires/ensures over pure functions. Recommendation: mark `old` as *deferred from slice 1* explicitly in CBC02 acceptance, so a slice-1 receipt cannot be read as `old` support.
3. **Python in conformance.** Conformance #1826 merged `tests/cbc-cache-cas-v1.py`, `tests/cbc-cache-sqlite-recovery-v1.py` and `tests/cbc-cache-writer-race-v1.py`. The fleet tooling rule (Rust, not Python, for checks and tests) treats these as migration debt. Recommendation: port them to Rust with golden parity, and delete the Python versions in the same change. This addendum does not remove them.
4. **Unverified provenance.** Dates, authorship and claims about third-party languages in #633 come from an external AI research conversation. #633's "Provenance and limits" section already says it is not independently verified; individual claims (for example creators, release dates and the "72 languages" census) should carry UNVERIFIED tags before any public whitepaper cites them.
5. **Agent-native implementation PRs still NOT_EXECUTED.** Java #3550, Rust #1880 and LLVM #2120 remain open drafts. Their reference programs record NOT_EXECUTED, and the local toolchains (JDK 21, rustc, clang, node, z3) can execute them. Execution receipts belong on those PRs, not here.

## 3. Initiative ID extension

| ID | Proposed contract | Acceptance / negative control |
|---|---|---|
| CBC21 | Verified hot upgrade. The authoritative actor state is linear across the upgrade seam. Commit is the per-actor atomic publication (ch27 §3.3 item 17). `migrate` is total over state descriptors, pure and bounded. Live sessions keep duality via a simulation map or are settled by fencing. Effect rows do not widen without admission. Proofs are bound to the generation. | Schema change without `migrate` rejected; dropped linear field rejected; abort returns the old heap untouched; post-publication downgrade without reverse migrator → `RollbackUnavailable`; widened effect rejected; stale generation-N reply rejected. See HU01–HU16. |

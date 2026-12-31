# Language decisions

Dated, explicit decisions that close open questions in
[`spec/12-open-questions.md`](../spec/12-open-questions.md). A decision
here is normative from its date; it supersedes conflicting prose in
chapters and legacy repositories. Decisions are never edited in place —
a later decision supersedes an earlier one by reference.

| Date | Decision | Closes |
| --- | --- | --- |
| 2026-12-22 | [Arithmetic: checked per type](2026-12-22-arithmetic.md) | S-24, S-25 |
| 2026-12-22 | [Suspension semantics](2026-12-22-suspension.md) | S-13, S-17 |
| 2026-12-22 | [Actor-hop fences](2026-12-22-actor-hop-fences.md) | S-06, S-57 |
| 2026-12-22 | [Drop and cleanup ordering](2026-12-22-drop-cleanup-ordering.md) | S-27 (cleanup half) |
| 2026-12-22 | [Full-AOT, zero-GC invariant](2026-12-22-aot-zero-gc-invariant.md) | S-15 |
| 2026-12-26 | [Grammar tracks the spec tip](2026-12-26-grammar-tip-sync.md) | — |
| 2026-12-31 | [Execution modes per backend](2026-12-31-backend-execution-modes.md) | — |

Every decision states: the rule, what backends must do, what must be
rejected, and the conformance obligations that prove it. Host-only
models are not guest evidence.

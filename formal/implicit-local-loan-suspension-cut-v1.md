# Implicit local loan suspension cut and retirement reference

The narrow implicit local loan profile does not admit suspension. For a future extension this model states a conservative cut: all ordinary loans must be released before suspension; cancellation enters a non-resumable retirement phase; derived loan, parent loan and owner retire in that order. Completion is terminal. A decreasing rank proves termination of the abstract cleanup sequence if steps execute; it does not establish scheduler fairness or wall-clock completion.

Run `node formal/implicit-local-loan-suspension-cut-v1.mjs`. Exhaustively explore nine reachable states and 99 state/action decisions, with an independent phase oracle, 14 admitted transitions, 85 denied and five unsafe variants detected.

Scope: one owner, one parent and one child, sequential abstract transitions only. No actual cancellation or suspension runtime, CFG extraction, concurrent event ordering, allocator, destructor or continuation ABI proof. Do not promote compiler parity based on this reference.

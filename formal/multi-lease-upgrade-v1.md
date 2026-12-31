# Multiple physical upgrade leases (bounded reference)

Companion to #2299, Java #3891 and LLVM #2449. The two earlier models each allow at most one outstanding lease per actor. This one allows three independent physical tickets, two distinct candidate identities, and a separate committed revision counter. Candidate abort consumes the candidate identity but does not advance the committed revision.

## Inductive accounting argument

For any finite set of uniquely issued tickets, let D be the set of tickets admitted but not physically completed. Let C be the charge. Initially D is empty and C = 0. An atomic fresh admission adds one element and increments C once. A cancellation changes only logical status, not membership in D or C. An exact physical completion removes precisely its live ticket and decrements C once. Rejected or duplicate operations, freeze, abort and publication do not change D or C. Therefore C = |D| by induction over these abstract linearized actions, assuming exact ticket authority, no reuse, checked arithmetic and atomic updates. Requiring C = 0 before preparation or STOP completion then implies D is empty at those boundaries. This argument is conditional, not a proof of the actual scheduler, memory model, ticket authentication or resource destruction.

## Executable bounded evidence

Run `python3 formal/multi-lease-upgrade-v1.py` and repeat with `-O`. 1,032 reachable states, 16,512 action attempts (including stutters), eight single-transition mutants rejected and six reached coverage classes. The model recomputes debt independently of the incremental counter. Three simultaneous pins, cancellation retaining debt, stale completion while another ticket remains, STOP with debt, abort followed by commit, and two commits are all reachable.

## Refinement and limits

One actor, three total ticket identities (not recycled), two total candidate identities, sequentially consistent atomic transitions. No mailbox, state migration, image loader, distributed failures, real execution frames, liveness or fairness. No compiler guest evidence. A backend must independently bind its actual physical completion, candidate authority, charge accounting and publication to these abstract transitions. Java and LLVM host probes test a subset, not the full model; other backends remain unqualified. Do not infer a runtime proof from this model.

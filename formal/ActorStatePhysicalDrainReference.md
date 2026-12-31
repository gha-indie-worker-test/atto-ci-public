# Actor state physical drain reference

The finite transition model separates logical cancellation/STOP from physical unwind. A cancelled turn keeps its read/write loan until explicit release or unwind; restart is forbidden until both turns and all loans are physically retired. Generation checks precede every turn operation. Two concurrent turns, two incarnations, exclusive write and shared read. Exhaustively checked 130 reachable states and 4940 state/action pairs; 7 deliberately broken variants produce counterexamples. Positive restart after unwind is required.

Run `node formal/ActorStatePhysicalDrainReference.mjs`. HOST_ONLY, not an implementation or memory-order proof. No fairness, scheduler progress, arbitrary turn count, generation wrap, or compiled guest claim. The model assumes atomic transitions and authentic identity; a real runtime must prove linearization and physical release. Existing static attached-state topology and actor reply contracts remain separate. All backend guest status remains NOT_EXECUTED.

## Same-incarnation turn reuse

Second independent model adds per-slot turn epochs, two per actor generation. Exhaustive checks: 620 states, 45880 state/action pairs; 8 mutants killed. Old release, cancellation and completion cannot affect the successor turn. Positive same-incarnation reuse and restart are explicit witnesses. Epoch exhaustion is fail-closed in the bounded model; implementation must separately specify machine-width exhaustion. No arbitrary-bound or runtime proof.

# Bounded rollout search: proof obligations and correctness argument

Status: mathematical argument for the atto-fleet#1 host-reference algorithm, not machine-checked proof, runtime refinement, or production authorization. See rollout-increment-v1.smt2 and bridge-rollout-v1.smt2 for the existing finite SMT obligations; this document does not replace them.

## Model

Let C and S be finite client and server artifact catalogs, each with 1–6 elements. A state is (X,Y), where X is a nonempty subset of C and Y a nonempty subset of S. The supplied pair relation K(c,s) is true only when both request and reply compatibility have been established for that pair under the relevant reader policies. A state is safe iff K(c,s) holds for every element of X times Y. An edge connects two safe states iff the symmetric-difference cardinality across the two membership sets is exactly one.

The state universe contains at most (2^6-1)^2 = 3969 states. This does not bound replicas, traffic, message drains, or the number of deployment operations outside the model.

## Termination and soundness

The planner queues the safe start state once. Every discovered neighbor is safe and connected to its recorded parent by exactly one allowed membership change. A parent record is inserted only for an unseen state. Induction on discoveries shows every recorded state is reachable by a safe path from the start. A finite state universe and at-most-once insertion ensure termination when the budget is not exhausted. Following parent pointers decreases discovery order until the start, so a returned path contains only valid edges and safe states.

## Completeness and shortest paths

With no early budget cutoff, the queue is FIFO. Assign each discovered state its parent distance plus one, with start distance zero. By induction over queue removals, all states at distance d are removed before states at distance d+1. Every reachable state at distance d+1 has a predecessor at distance d; processing that predecessor either discovers the state or finds it previously discovered at distance at most d+1. The parent path establishes the reverse inequality. Therefore the first recorded distance is the true minimum. If the goal is reached, the reconstructed sequence minimizes the number of membership changes among safe paths. If the queue empties without the goal, the discovered set contains the start and is closed under all allowed edges; induction on path length proves the goal unreachable in this supplied model.

A budget cutoff is deliberately inconclusive (BUDGET_EXHAUSTED), not a NO_ROUTE proof. The adapter's SEQUENCE_LIMIT result likewise makes no claim of non-reachability. INCOMPATIBLE_ENDPOINT describes the provided endpoints only. None of these statuses grants apply authority.

## Evidence and limits

- atto-fleet#1: 1,755 bounded assertions in authoring JavaScript, including 16 compatibility matrices and 81 endpoint pairs per matrix, compared with an independent Floyd–Warshall distance oracle.
- Integrated Node v22.16.0 execution: seven checks passed with exact Git blobs for the cohort planner, adapter, sequence and pair verifiers, test, and protocol-registry donor.
- The matrix and state model must be derived from immutable, complete, authenticated inventories and independently qualified schema checks before the result can inform an actual rollout. The current adapter checks directional compatibility and independently replays its found sequence, but cannot establish extraction completeness, artifact provenance, provider enforcement, resource availability, quiescence, or live epoch fencing.

Future proof refinement: formalize the queue invariant and distance lemma in Lean, prove the bitmask representation preserves the set model, and bind the returned plan to an authenticated architecture, artifact inventory, compatibility-policy revision and deployment epoch. A positive plan is advisory until those obligations and provider checks are satisfied.

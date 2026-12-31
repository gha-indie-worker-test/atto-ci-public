# Cancellation-aware capacity retirement (MODEL_ONLY)

This model extends the restricted atomic-bundle DAG progress profile and complements the existing continuation capacity/retirement suite (#811), actor pressure suite (#615), and capacity certificate candidate (#2288). It does not replace their evidence or certify implementation behavior.

The finite abstraction has three task declarations, one finite resource with capacity 1 or 2, and a feasible positive demand for each task. Each task starts pending. It acquires capacity only after all prerequisites have successfully retired. A held task may quiesce successfully or receive a cancellation request. A cancellation request retains its capacity charge; physical quiescence is a separate abstract event, and retirement returns the charge exactly once. Cancelled prerequisites propagate cancellation, not successful completion. An unstarted task may be explicitly cancelled without acquiring capacity.

## Conditional proof

Assume a finite DAG, feasible atomic bundles, no external dependencies, and the ability of every running or cancellation-requested task to physically quiesce. Every holding phase has an enabled settlement or quiescence/retirement transition. If no task holds a charge, choose a minimal unfinished task in the prerequisite DAG: its predecessors have retired, so it either has a cancelled predecessor and can propagate cancellation, or all prerequisites succeeded and the bundle fits. Thus a nonterminal modeled state has an enabled progress transition without requiring an arbitrary external cancellation.

The phase weights are pending=4, holding=3, cancel-requested=2, quiesced=1, retired=0. Every modeled transition strictly decreases total weight. Hence every maximal sequence of actual modeled transitions ends within 4N transitions (not a wall-clock or scheduler bound). Credit stays reserved through quiescence until retirement; the capacity invariant holds in every reached state.

## Evidence

The exhaustive reference explores all 25 three-task DAGs and all positive feasible one-resource demand combinations for capacities 1 and 2: 225 models, 15,057 visited states, 31,839 transitions. Four deliberately weakened rules yield concrete counterexamples: early refund, retirement before quiescence, omission of failed-prerequisite propagation, and treating cancellation as success.

The model assumes atomic state transitions and honest physical quiescence events. It does not prove that any real task quiesces, that a scheduler performs enabled steps, that physical memory is released, or that a compiler extracts complete dependencies. It does not cover resource generations, dynamic tasks, multiple resources, asynchronous cleanup, arbitrary FFI or runtime refinement. This is MODEL_ONLY and no backend status is promoted.

Reproduce with `node formal/cancellation-capacity-retirement-v1.mjs`. The exact authored JavaScript functions were executed before commit and read back byte-identical; hosted qualification is separate.

## Two-resource extension

`cancellation-capacity-bundles-v1.mjs` extends the exhaustive model to two independently bounded resources, every feasible nonzero atomic bundle, all 25 three-task DAGs, and both capacities 1 and 2 per resource. It compares event enumeration to independent destination-state filtering with a separate capacity balance calculation, checks conditional enabled progress separately from optional cancellation, and computes longest actual path in descending phase-rank order. The 19,725 configurations visit 1,351,869 states and 2,735,928 edges; 96,258 terminal-state visits; longest path 12 (4N). A two-task, two-resource partial-acquisition hold-and-wait witness illustrates why the atomic bundle assumption matters. No new runtime or arbitrary scheduler guarantee; exact model functions executed in authoring isolate and blob verified. Hosted replay pending.

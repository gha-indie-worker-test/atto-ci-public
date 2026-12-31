# Deterministic actor checkpoints v1

Proposed extension of the actor scheduling model (#207, #272) and [effect journal](cbc-agent-replay-v1.md). This describes test execution and introduces no guest syntax.

## Boundary and identity

Event zero begins after validation. A cut at k includes exactly k successful decisions and precedes the next clock advance. Count DATA delivery, task steps, timer delivery and terminal wakes exactly as in atto.actor-schedule.v1. Failed operations do not yield resumable cuts. A predicate must return true on an independent view at the requested cut. A missing cut or false predicate fails the request.

Bind a cut to its scenario, schema, original seed, exact decision prefix, virtual clock, next logical ID, random cursor and remaining budgets. Include all runnable and suspended task state, queue order and payload, timer deadlines, generations, ownership and counters. Preserve actor serialization during suspended handler execution. Never advance time while work is enabled.

## Resume

Restore into independent mutable storage. Changing a prior result, an inspection view or another branch must leave the saved image unchanged. Preserve prefix observations without repeating work or external writes. Keep the original decision budget. With no overrides the entire trace must equal uninterrupted execution, including enabled options and final state. A forced suffix starts at k, consumes no random draws for forced choices and must be fully consumed. Reject ineligible choices. Validate the resulting full trace through ordinary replay.

In the Node oracle, use `checkpoint(scenario,k,{seed,maxSteps,predicate})`, `image.inspect()` and `image.resume(['step:worker'])`. The closed-over image is process-local. The predicate operates on trusted model input. No serialized image importer is defined.

## Evidence boundaries

Run `node --test tests/deterministic-actor-model.test.mjs`. This verifies the bounded model. Runtime qualification must separately identify the compiler revision, workload, restoration mechanism and any host-controlled state. Comparing guest output cannot independently demonstrate that no input was redelivered. Require a delivery counter or equivalent negative control. Report unexecuted and unsupported capabilities explicitly.

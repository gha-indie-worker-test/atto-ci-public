# Portable dependency planning for typed dataflow

Draft companion to #1027. This profile adds library operations without changing grammar. All compiler profiles remain NOT_EXECUTED.

## Layers and identity

- G1. Core checks dense slot bounds and masks without allocation. Each of 0 through 62 slots has one signed i64 row. Bit j of row i means that i requires j. Reject negative and out-of-domain bits before shifting. Empty graphs accept only the empty mask.
- G2. Alloc owns rows. Replacing one row returns independent storage and leaves parent and sibling revisions intact. Diff compares rows only under a common graph identity and unchanged slot mapping. A slot is meaningful only within that mapping. Reuse after remapping requires fresh evaluation. An external workspace ID or actor reference cannot substitute for a slot.
- G3. Std computes the least set containing changed nodes and closed under downstream edges, including inside cycles. Seed with changed inputs, changed rows in the new topology and every invalid cache entry. Validate key, operator version, effects, tracked reads including absence, numerical profile and tenant scope before accepting clean values. Missing evidence forces fresh computation or rejection for unsafe effects. Apply #1037 and #1074 for retained state and #1064 for weighted operators.
- G4. In each round select all unfinished vertices whose predecessors were complete before that round. Emit the intersection with the affected set if nonempty. Advance by the full selection. Reject any stalled nonterminal round including a cycle outside the affected set. No partial plan may escape. This order deliberately preserves cold evaluation barriers. Explicit delayed feedback belongs to a separate iterative profile.
- G5. Before dispatch, verify port types, affine consumption, shared-read lifetimes, compiled operator identity and capabilities. A mask grants no authority. Use sealed AOT calls only. Single-threaded and parallel modes must agree on committed results. Bound in-flight work, honor backpressure and retire buffers once after outstanding users quiesce. Failure or cancellation before publication preserves the previous revision. External effects need independent idempotency or reconciliation.
- G6. Actor heaps own private state. TenantVMs enforce tenant boundaries. Fabric placement requires transferable values and authenticated destinations. A checkpoint records logical inputs, topology, versions and progress. Revalidate capabilities and reconstruct device storage on recovery.

## Example and qualification

Rows [0,1,1,6] form a diamond. Cold waves are [1,6,8]. Changing slot 1 gives [2,8]. Removing the dependency of slot 2 yields [0,1,0,6]. The row diff seeds bit 4, producing [4,8] in the child. Validate each committed result against a fresh run. Exercise reversed slot order, self loops, disconnected cycles, invalid high bits, reordering and cancellation. Typed ports, runtime execution, shared persistent trees, distributed recovery and compiler adoption require independent evidence.

# Verified collectives and distributed training recovery

DESIGN TARGET / NOT_EXECUTED. Keyword spellings are provisional, not adopted grammar. Preserve full AOT, zero guest GC, actor isolation, ownership, stackless continuations and explicit effects.

Contextual candidate collective; standard library all_reduce/all_gather/reduce_scatter/all_to_all/broadcast/barrier. Typed participants, mesh epoch, sequence, dtype, shape and operation; reject mismatches or fail boundedly, never silently hang. Cancellation fences device buffers. Coordinated checkpoints bind step, weights, optimizer, RNG, data cursor and epoch; atomic publication, stale worker fencing and recovery. Scaling ladder 1/8/64/512/4096 GPUs illustrative only; each tier independent evidence.

## Acceptance obligations
- matched all_reduce
- collective order mismatch
- participant epoch mismatch
- cancel with in-flight buffer
- partial checkpoint publication: reject
- stale worker write: reject
- restart restores optimizer RNG cursor
- scale tier evidence cannot promote next tier

Extend #1018/#1019; reconcile existing heterogeneous execution and reclamation work before readiness.

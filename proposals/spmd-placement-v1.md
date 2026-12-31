# SPMD types, device meshes and tensor placement

DESIGN TARGET / NOT_EXECUTED. Keyword spellings are provisional, not adopted grammar. Preserve full AOT, zero guest GC, actor isolation, ownership, stackless continuations and explicit effects.

Contextual candidates: mesh, shard, replicate. Types encode global/local shape, mesh identity, axis mapping, replicated/sharded/partial state and reduction operator. Reject incomplete partial values, incompatible meshes, invalid shard sizes unless explicit uneven policy, and implicit communication. Resharding is an explicit effect; runtime membership and device availability checked dynamically.

## Acceptance obligations
- valid row sharding
- uneven shard without policy: reject
- partial tensor consumed as complete: reject
- mesh mismatch: reject
- explicit reshard with ownership transfer
- replica divergence: reject

Extend #1018/#1019; reconcile existing heterogeneous execution and reclamation work before readiness.

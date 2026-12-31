# Actor allocation epoch reference v1

Abstract atomic-transition model: two actor slots, two generations per slot, one unique weighted receipt per generation. The receipt identity is (slot, epoch). A prepared receipt may be committed only while its generation is live and current and both actor and global remaining capacity suffice. Retirement clears only the retiring generation's accepted charge. Old prepared receipts are explicitly rejected on commit; stale closed receipt refunds are denied without mutation. Reincarnation advances the epoch without changing peer accounting. Identity reuse or wraparound is disallowed; real implementations must fail closed on epoch exhaustion.

The independent oracle derives charge from accepted receipt phases and tests post-state capacity rather than using the candidate subtraction guard. Exhaustively explore reachable abstract states for two weight vectors, actor cap 1 or 2, global cap 0–3. All operations, including disabled operations, are checked. Actual authoring V8 execution:

```json
{"scenarios":16,"states":16896,"edges":270336,"denied":225682,"retired":17178,"reborn":3616,"staleCommit":11994,"staleRefund":7070,"globalDenied":1010,"mutants":{"oldCommit":1680,"oldRefund":330,"omitGlobal":1010,"peerRetire":1314,"epochReuse":3616}}
```

Counters are transition observations across scenarios, not independent production tests. Mutation controls distinguish stale commit, stale refund, omitted global quota, peer retirement and epoch reuse. The model explicitly excludes more than two generations, more than one receipt per generation, crash recovery, arbitrary thread interleavings inside an operation, actual memory ordering, and implementation refinement. It is not a proof of production runtime linearizability or native AOT parity. For each backend require exact-head implementation tests of the same outcomes with real overlapping calls, no silent receipt reuse, and negative tests for retired generations.

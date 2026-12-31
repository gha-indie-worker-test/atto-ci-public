# Borrowed byte transfer v1

Proposed complement to [item capabilities](read-write-capability-dispatch-v1.md) and [byte storage](byte-buffer-v1.md). These are semantic signatures. No operator, channel ABI or grammar changes.

| Operation | Input loan | Outcome |
| --- | --- | --- |
| Reader.read | exclusive MutByteView | Data(n), Eof, Failed(n, error) |
| Writer.write | shared ByteView | Accepted(n), Failed(n, error), IndeterminateWrite |

For empty views return Data(0) or Accepted(0) without touching the endpoint. Otherwise Data requires positive progress. Every known count is between zero and the offered length. Check before slicing. A read initializes only the reported prefix for consumption. EOF consumes nothing. A failed read exposes its initialized prefix with the failure. WouldBlock is a separate retryable condition, never EOF. Neither operation retains the view beyond its loan.

## Adapters

For write_all, offer the remaining suffix. Advance exactly once by the reported count even on failure. Return the committed count and stop on failure. A zero success on nonempty input stops with NoProgress. For indeterminate completion expose only the previously confirmed lower bound and disallow replay. For read_exact stop at capacity without probing EOF. Return UnexpectedEof with the filled count on early EOF. Never treat an invalid count as a successful transfer.

A transfer loop drains each initialized prefix before refilling. If the sink fails, preserve the pending bytes and any source failure. For ABCDE and counts 2,1,2 the offers are ABCDE, CDE, DE. Failure after two known bytes leaves CDE. Acceptance, flush, durability and close are distinct. Separate Flusher, Closer and Seeker contracts require separate authority.

## Suspension

AsyncReader and AsyncWriter require the suspension effect. A forbidden mutable loan cannot cross suspension. Use a permitted stable operation-owned lease or reject before submission. Cancellation requests and actor termination do not retire device access. Completion or confirmed retirement wins once for the operation generation. Ignore stale notifications after reuse. Only then release the loan. Never reconstruct a rejected owner after indeterminate external delivery.

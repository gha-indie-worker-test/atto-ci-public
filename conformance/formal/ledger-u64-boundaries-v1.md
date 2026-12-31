# Full-width reservation boundary contract

Use eight caps: 0, 1, 2, 2^63-1, 2^63, 2^63+1, 2^64-2, 2^64-1; the seven positive values are reservation sizes. Test two ordered requests on a fresh two-slot ledger and both reclaim orders. Compare with a widened sum, including when the first request is denied. 784 cases, 622 admissions, 946 denials.

The 64-bit bit-vector model establishes six safety obligations, with three satisfiable controls. Assumes serialized operations, valid live receipt ownership and actual reclaim before acknowledgement. This is not a proof of physical allocation, identity representation, concurrent scheduling or guest lowering.

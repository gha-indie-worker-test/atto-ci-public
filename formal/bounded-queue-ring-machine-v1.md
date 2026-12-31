# Machine-integer ring index obligations

Companion to mathematical-index ring refinement in #1454 and native FIFO regressions LLVM #1852 / Forge #934. These are standalone QF_BV models for unsigned 32- and 64-bit arithmetic, any representable nonzero capacity and valid indices.

For `index < capacity`, prove `index+1` does not wrap, is at most capacity, and a conditional reduction stays in range. This justifies equivalence to remainder by a positive capacity in this one-step domain. Separately model the carry-avoiding offset mapping: if offset >= capacity - head, subtract the gap; otherwise add head and offset. Prove range, unwrapped addition safety, injectivity, survivor mapping and successor consistency. Two SAT controls demonstrate omitted reduction and carry loss under naive addition. Each file expects eight UNSAT then two SAT.

These are arithmetic obligations, not a proof of any actual runtime, memory ordering, representable object allocation, scheduling, or compiler guest behavior. The offset formula is an abstract reference, not a production change. No use for physical safety certification. Run both files with Z3 and require exact ordered verdicts; reject unknown or skipped queries.

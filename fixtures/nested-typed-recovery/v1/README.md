# Nested call-boundary typed recovery v1

The same source is compiled unchanged by the bounded linked LLVM and Cranelift profiles. The inner handler maps multiplication overflow to 73; the caller handles its own checked addition or signed division overflow with a distinct -91. Divide-by-zero propagates with status 2 and must not publish output. An inner successful recovery is consumed as an ordinary value by its caller. This is dynamic nesting across function boundaries, not general lexical nested try/finally or resource cleanup.

The independent __int128 host oracle exhausts 13^4 input tuples and three prior output sentinels (85,683 calls). The expected output is:
```
NESTED_RECOVERY_PASS calls=85683 inner_ok=38811,8034,3243,105 inner_caught=27720,5460,2310,0
```
Each four-count row is ordered as normal, outer addition overflow, divide-zero propagation, outer division overflow. Reference control was executed locally under Clang UBSan at O0 and O2, 171,366 calls total. Five actual defective controls WRONG_INNER, EAGER_ZERO, WRONG_OUTER, CATCH_ZERO, WRITE_FAIL were rejected. Z3 4.13.3.0 executed nested.smt2 with seven UNSAT and three SAT control witnesses. Model abstracts arithmetic classifications; not compiler refinement or cleanup proof. Real compiler-linked execution requires separate exact-head receipts.

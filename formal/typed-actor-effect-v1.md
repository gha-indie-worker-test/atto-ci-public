# Typed actor DATA effect — bounded symbolic closure

This model contains four arbitrary function nodes, arbitrary directed call edges, independent handler and initializer roots, direct initializer sends, unknown target flags and two distinct nominal message families. Bit vectors 00/01/10 encode no send (explicit Never as a bound), WorkerEvent and an unrelated nominal family; 11 is excluded.

The bounded frontier recurrence and Floyd–Warshall transitive closure independently compute reachability. Admission rejects every reachable unknown call or payload inconsistent with the explicit effect bound. Adding roots cannot turn a rejection into acceptance. Omitted source clauses, task/generator/spawn semantics and runtime CONTROL are outside this model.

## Execution

```sh
z3 formal/typed-actor-effect-v1.smt2
```

Local Z3 4.13.3.0 executed the exact Git blob `e9a3893e5621f63fb45ddbb1193151f029567be0`: six UNSAT negated obligations and five SAT counterexample controls in the authored order. The five controls ignore initializer effects, stop at roots, coerce nominal families, ignore unknown call targets, or deny everything. This is a bounded symbolic model, not a proof of arbitrary-size graphs or production compiler refinement.

Rust graph candidate: atto-lang/atto-source.rs#406 and current-main integration commit cc5d41fea0bdef19c71ad5c255e7c9e53b03856c, graph blob b8bc50692d8a609ec19c340226d7c339a73630e2. No compiled Atto guest, native AOT, backend parity or new registry PASS claim.

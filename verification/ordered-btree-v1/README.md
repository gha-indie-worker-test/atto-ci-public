# Ordered B-tree v1 reference and acceptance contract (proposed)

Companion to atto-spec #484 (total ordering, not PartialOrd). This reference uses safe integer keys and values, exclusive operations, and a count bound; no production compiler integration or fixed backing storage. API spellings are provisional. All 11 guest profiles (.rs, .llvm, .cranelift, .java, .net, .wasm, .forge, .js, .atto, .realtime, .hdl): NOT_EXECUTED.

## Reproduce
- node tests/ordered-btree-reference-v1.mjs
- z3 verification/ordered-btree-v1/occupancy.smt2

Executed in isolated V8: 204113 checked operation transitions (including repeated prefixes), 31495 capacity denials, 6 structural mutation controls. Exact source blob 7f252f57c4c912cba7ff8fdfd9f2773d53581313. Exhaustive operation sequences up to length five over three keys and capacities 0..3, plus directed growth and contraction and seeded mixed traces at degrees 2,3,6,16. Independent sorted Map oracle and structural validator after each transition. Z3 4.13.3.0 via native API: four UNSAT counterexample queries and two SAT mutation controls, blob ca4d6e1e750fa89877e2d6f9d0bd4a32d8e634ba. Arithmetic model only, not full algorithm refinement or machine-width proof.

## Proposed semantic contract
- Total, stable, lawful, terminating comparison; compare equal means same key identity for map purposes. No arbitrary PartialOrd or float NaN admitted without an explicit total policy. A comparator cannot mutate/reenter the map or suspend during structural mutation.
- Insert distinct key changes size by one; replacement preserves size and returns prior value. Removal returns prior value or absence, absent removal is observationally unchanged. Iteration strictly ordered; no duplicate equivalent keys. Range bounds require separate tests.
- Every node has at most 2t-1 entries; nonroot at least t-1; internal child count is entries+1; root may be empty only if leaf; all leaves same depth; child intervals disjoint and ordered; every node uniquely owned and reachable exactly once.
- Bounded capacity rejection occurs before mutation; replacement of existing key at full capacity is legal. Real allocator failure must be separately modeled and tested, with rollback or pre-reservation. JS reference allocates dynamically and is NOT no-alloc, WCET, guest, ABI, or actor containment evidence.
- Shared entry/iterator loans block structural mutation; exclusive mutable entry/iterator loans block competing loans. Keys remain immutable while resident. No stale refs after removal, owner drop, actor migration, generation change or forbidden suspension. Actor arena and stack pool profiles must separately prove placement and checked lifetimes.
- Backend semantics identical; physical layout may differ. Default candidate t=6 like Rust, not a frozen ABI. Require width-checked capacities and index arithmetic, actual guest compilation and runtime results, negative no-artifact checks, exact compiler and fixture hashes, real executed runner steps. No synthetic parity.
- Next: native implementation with explicit reservation and drop semantics; adversarial comparator and allocation failure controls; range/iterator and borrow negatives; formal refinement, pool index bounds, lifetime and capacity proof; common Atto source fixtures once canonical syntax is established.

Overlap triage: spec #484 is complementary comparison authority; Java #522 core collections and LLVM #1111/#1125 owner lowering are related prerequisites, not claimed resolved. Legacy and current B-tree search returned no directly matching B-tree model among results; full integration overlap audit remains required. No private source export.

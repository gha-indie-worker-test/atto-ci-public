# ADT DATA v1 wire-shape verification

The canonical contract is contracts/actor-adt-data-wire-v1.json. This abstract bitvector model checks the fixed header predicate, exact tag and size, a 16-bit length field capped at 256 and byte-order identity for every 64-bit pattern. The error UTF-8 validity predicate is an input assumption, not an independently proved decoder. Local Z3 4.13.3.0 executed the exact model blob c603224943d3279f409cb7612ade5fde1d591e52: five UNSAT counterexample queries and six SAT witnesses (three deliberately defective models and three valid variant controls). No production-code refinement, actor identity, lifecycle, mailbox admission or CONTROL authority is asserted.

Run: `z3 formal/adt-wire-shape-v1.smt2`. Expected solver result sequence: five unsat, six sat.

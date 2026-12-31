# Scalar defer frame refinement v1

Independent reference for the Java #2865 restricted native callback ABI.
The serialized induction uses arbitrary finite capture count, a live prefix,
a strictly decreasing top rank, zeroized retired cells and a first-failure
witness. The solver must report 13 UNSAT counterexample obligations and
4 SAT controls. The finite oracle enumerates 9,840 ternary status sequences
for one through eight captures and kills FIFO, error overwrite, retained
slot, early return and failed-output publication mutants.

This is abstract reference evidence only. Every backend guest/physical
allocation status remains NOT_EXECUTED by this contract. It assumes returning
trusted callbacks and a complete registration prefix. It does not model panic,
raise, cancellation, suspension, scheduler fairness, callback longjmp,
reentrant frame access, host stack usage or production compiler refinement.
The emitted native implementation requires its own actual compiler/guest
and memory-safety evidence.

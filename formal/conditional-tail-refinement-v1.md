# Conditional-return tail refinement v1

Run `python3 formal/check-conditional-tail-refinement-v1.py` with Z3.
The model compares two independent encodings: a lowest-terminal-index oracle
and a reverse-folded nested lazy branch tree (the shape used by the closed
native Cranelift conditional-return profile). It checks the 64-bit return
value, first-fault behavior and the exact set of reached operands, over
sixteen gates and an ordinary fallback. An explicit selector in this model
is one signed i64 literal; the separate conditional-return-v1 model covers
the selector-list induction step. All bit patterns, fault flags and selector
choices are symbolic. Seven counterexample queries must be UNSAT, three
weakening witnesses SAT.

The trace is a bit mask of reached operand indices, not a count of machine
instructions. Each index is represented by one evaluation in the modeled
lowering. This does not establish the production compiler's multiplicity,
instruction ordering, exception cleanup, ownership, arbitrary-length tails,
or full ADT/union semantics. Those require code-level refinement and guest
tests. Faults have no returned value; their zero encoding is unobservable.

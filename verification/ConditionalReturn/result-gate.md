# Abstract Result conditional return gate

Local Z3 shared library execution on 2026-12-01: seven UNSAT followed by three SAT, exact expected results. Git blob cd8dcc33dd179d2695feec4283172c3698145021; SHA-256 b6b21c1aa08339db7fb793a86aeddcca5cf2cb31f5cfa14e5b23f0b2e03fe048. Reproduce with z3 -smt2 verification/ConditionalReturn/result-gate.smt2.

The model assumes a saved abstract tag/payload after evaluation. The invalid tag states and arbitrary inactive payload are model controls, not claims about the concrete Result representation. This proves neither concrete ABI admission, evaluation multiplicity, emitted CIL, cleanup, nor allocation behavior. Actual compiler execution and refinement are separate gates.

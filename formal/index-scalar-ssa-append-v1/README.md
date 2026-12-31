# Straight-line scalar SSA append reference

This is an abstract arithmetic model for the host-side checked CFG projection: parameter IDs occupy [0,p), freshly emitted operations allocate the next definition ID, and operand mappings refer only to existing definitions. The model assumes sequential publication and validated mapping inputs. It does not prove the real parser, emitter, native execution, CFG dominance with branches/phi nodes, ownership or check elision.

Run `z3 -smt2 scalar_ssa_append.smt2`. Expected: five UNSAT obligations followed by three SAT controls (self-use, capacity overflow, operand order distinction). The simple one-step invariant is inductive over append steps under the stated assumptions. No producer qualification is implied.

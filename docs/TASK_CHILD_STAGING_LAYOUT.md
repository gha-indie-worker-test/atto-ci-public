# Task child staging layout
Exact QF_BV model of the 40-byte header, 64 eight-byte slots, 552-byte frame,
and bounded scratch indices following frame locals, optional state ticket
and four resume control locals. Checks i32 unsigned widening and wrap.
Nine UNSAT obligations and four SAT controls; mutate scratch base to omit the
four control locals and require the overlap obligation to become SAT.
This is an arithmetic reference, not compiler refinement, float semantics,
allocation-failure recovery, or suspended cleanup execution proof.

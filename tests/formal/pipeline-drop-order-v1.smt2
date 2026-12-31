; Abstract static drop ordering for conditionally live resources.
; Smaller rank means earlier destruction. Distinct ranks are required.
; This is a finite ordering proof, not a proof of compiler emission.
(set-logic QF_LIA)
(declare-const rankA Int)
(declare-const rankB Int)
(declare-const rankC Int)
(assert (distinct rankA rankB rankC))
(assert (and (<= 0 rankA 2) (<= 0 rankB 2) (<= 0 rankC 2)))
; A then B on the long arm, B alone on the short arm.
; Reversing discovery order incorrectly places A before B.
(push)
(assert (< rankA rankB))
(assert (< rankB rankA))
(check-sat)
(pop)
; A valid static order exists for both arms.
(push)
(assert (< rankB rankA))
(check-sat)
(pop)
; If both arms can own A and B but acquire them in opposite order,
; no static flag-only destructor ordering satisfies both.
(push)
(assert (< rankB rankA))
(assert (< rankA rankB))
(check-sat)
(pop)
; Three co-live resource precedence constraints, transitive consequence.
(push)
(assert (< rankC rankB))
(assert (< rankB rankA))
(assert (not (< rankC rankA)))
(check-sat)
(pop)
; Contradictory constraints form a cycle: fail closed.
(push)
(assert (< rankC rankB))
(assert (< rankB rankA))
(assert (< rankA rankC))
(check-sat)
(pop)
; Acyclic constraints are satisfiable for this three-resource graph.
(push)
(assert (< rankC rankB))
(assert (< rankB rankA))
(check-sat)
(pop)

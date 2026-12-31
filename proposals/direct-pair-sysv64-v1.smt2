; Bounded model of a final two-u64 Pair after n u64 arguments.
; Locations 0..5 are integer argument registers. Stack word 0 is
; location 6 at entry RSP+8. No hidden arguments or mixed classes.
; This proves properties of the model only. Check machine code separately.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const field Int)
(assert (and (<= 0 n) (<= n 9) (<= 0 field) (< field 2)))
; Independent whole-aggregate rule: reserve two free registers together
; or leave any residual register unused and append after stack arguments.
(define-fun occupied () Int (ite (< n 6) n 6))
(define-fun spilled () Int (- n occupied))
(define-fun fits () Bool (>= (- 6 occupied) 2))
(define-fun required () Int (+ field (ite fits occupied (+ 6 spilled))))
; Candidate DirectPair prefix rule and slot calculation.
(define-fun start () Int (ite (> n 4) (ite (> n 6) n 6) n))
(define-fun actual () Int (+ start field))
; Non-vacuity and a counterexample for a broken split-at-five rule.
(check-sat) ; sat
(push 1)
(assert (= n 5))
(assert (not (= (+ n field) required)))
(check-sat) ; sat
(pop 1)
; Search for wrong placement, overlap with any prefix slot, or split pair.
(push 1)
(assert (or (not (= actual required))
            (< actual n)
            (and (< start 6) (>= (+ start 1) 6))))
(check-sat) ; unsat
(pop 1)
; Stack field loads must be aligned and contained in the incoming Pair.
(push 1)
(assert (not fits))
(define-fun offset () Int (* 8 (- actual 5)))
(define-fun base () Int (* 8 (+ spilled 1)))
(assert (or (< offset base) (> (+ offset 8) (+ base 16))
            (not (= (mod offset 8) 0))))
(check-sat) ; unsat
(pop 1)

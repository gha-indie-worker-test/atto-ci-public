; Arbitrary positive OS commit unit. Model integer page rounding, not RSS.
(set-logic QF_NIA)
(set-option :timeout 5000)
(declare-const p Int)
(declare-const reserve Int)
(declare-const cap Int)
(declare-const end Int)
(assert (and (> p 0) (>= reserve cap 0) (>= end 0)))
(define-fun floorcap () Int (* (div cap p) p))
(define-fun floorreserve () Int (* (div reserve p) p))
(define-fun roundend () Int (* (div (+ end (- p 1)) p) p))
; admission against rounded cap exactly characterizes writable page footprint.
(push)(assert (distinct (<= end floorcap) (<= roundend cap)))(check-sat)(pop)
(push)(assert (<= end floorcap))(assert (or (> roundend floorreserve) (> roundend cap) (< roundend end)))(check-sat)(pop)
(push)(assert (<= end floorcap))(assert (distinct (mod roundend p) 0))(check-sat)(pop)
; General aligned increment lemma: two arbitrary nonnegative page counts.
; An aligned old and new boundary have these quotient witnesses by definition.
; Prove the increment is exactly a nonnegative number of whole pages,
; avoiding a redundant nonlinear div/mod identity in the solver.
(declare-const old Int)
(declare-const old_pages Int)
(declare-const new_pages Int)
(declare-const next_boundary Int)
(push)(assert (and (>= old_pages 0) (>= new_pages 0)
                   (= old (* old_pages p)) (= next_boundary (* new_pages p))
                   (<= old next_boundary)))
(assert (or (< (- new_pages old_pages) 0)
            (< (- next_boundary old) 0)
            (distinct (- next_boundary old) (* (- new_pages old_pages) p))))
(check-sat)(pop)
; SAT controls for legacy raw-byte charging and subpage commits.
(push)(assert (= p 4096))(assert (= cap 4097))(assert (= end 4097))(assert (<= end cap))(assert (> roundend cap))(check-sat)(pop)
(push)(assert (= p 4096))(assert (= old 1024))(assert (distinct (mod old p) 0))(check-sat)(pop)

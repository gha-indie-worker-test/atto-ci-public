; Abstract direct handler routing before root/actor escalation.
; effect: 0 throw, 1 raise, 2 panic, 3 cancellation.
; frame: 0 other, 1 catch, 2 trap, 3 recover, 4 cleanup.
; Identity is an abstract integer token, not a backend pointer or allocation.
(set-logic AUFLIA)
(set-option :timeout 10000)
(declare-const effect Int)
(declare-const original Int)
(declare-const i Int)
(declare-const selected Int)
(declare-const target Int)
(declare-const payload Int)
(declare-const cleaned Int)
(declare-fun frame (Int) Int)
(declare-fun matches (Int) Bool)
(declare-fun prefix_cleanup (Int) Int)
(assert (<= 0 effect 3))
(assert (= (prefix_cleanup 0) 0))
(define-fun eligible ((j Int)) Bool
  (or (and (= effect 0) (or (and (= (frame j) 1) (matches j)) (= (frame j) 2)))
      (and (= effect 1) (= (frame j) 3))))
(define-fun prior_none ((k Int)) Bool
  (forall ((j Int)) (=> (and (<= 0 j) (< j k)) (not (eligible j)))))
(define-fun inv ((k Int) (h Int) (t Int) (p Int) (c Int)) Bool
  (and (<= 0 k) (= p original) (<= 0 c k)
       (or (and (= h (- 1)) (= t (- 1)) (prior_none k) (= c (prefix_cleanup k)))
           (and (<= 0 h) (< h k) (eligible h) (prior_none h)
                (= t (frame h)) (= c (prefix_cleanup h))))))
; Base case has no handler, no cleanup, and the original identity.
(push) (assert (not (inv 0 (- 1) (- 1) original 0))) (check-sat) (pop)
(assert (inv i selected target payload cleaned))
(assert (<= 0 (frame i) 4))
(assert (= (prefix_cleanup (+ i 1)) (+ (prefix_cleanup i) (ite (= (frame i) 4) 1 0))))
; The transition consumes one frame. Prior selection absorbs subsequent frames.
(define-fun choose () Bool (and (= selected (- 1)) (eligible i)))
(define-fun next_selected () Int (ite choose i selected))
(define-fun next_target () Int (ite choose (frame i) target))
(define-fun next_payload () Int payload)
(define-fun next_cleaned () Int (+ cleaned (ite (and (= selected (- 1)) (= (frame i) 4)) 1 0)))
; 2: induction over an arbitrary prefix, not a fixed depth.
(push) (assert (not (inv (+ i 1) next_selected next_target next_payload next_cleaned))) (check-sat) (pop)
; 3: nominal identity is never replaced, even on a matching catch/trap.
(push) (assert (distinct next_payload original)) (check-sat) (pop)
; 4: after selection, target/identity/cleanup count are absorbing.
(push) (assert (>= selected 0))
(assert (or (distinct next_selected selected) (distinct next_target target)
            (distinct next_payload payload) (distinct next_cleaned cleaned))) (check-sat) (pop)
; 5: a nonmatching typed catch cannot intercept a throw.
(push) (assert (= selected (- 1))) (assert (= effect 0)) (assert (= (frame i) 1)) (assert (not (matches i)))
(assert (distinct next_selected (- 1))) (check-sat) (pop)
; 6: raise bypasses catch and trap.
(push) (assert (= selected (- 1))) (assert (= effect 1)) (assert (or (= (frame i) 1) (= (frame i) 2)))
(assert (distinct next_selected (- 1))) (check-sat) (pop)
; 7: panic and cancellation cannot be intercepted by a user frame.
(push) (assert (or (= effect 2) (= effect 3))) (assert (distinct next_selected (- 1))) (check-sat) (pop)
; 8: before handler selection a cleanup frame contributes exactly once.
(push) (assert (= selected (- 1))) (assert (= (frame i) 4))
(assert (or (distinct next_cleaned (+ cleaned 1)) (distinct next_selected (- 1)))) (check-sat) (pop)
; 9: ordinary throw must not be intercepted by recover before boundary escalation.
(push) (assert (= selected (- 1))) (assert (= effect 0)) (assert (= (frame i) 3))
(assert (distinct next_selected (- 1))) (check-sat) (pop)
; SAT controls exercise each eligible handler and a cleanup at depth zero.
(push) (assert (= i 0)) (assert (= effect 0)) (assert (= (frame i) 1)) (assert (matches i)) (assert (= next_selected 0)) (check-sat) (pop)
(push) (assert (= i 0)) (assert (= effect 0)) (assert (= (frame i) 2)) (assert (= next_selected 0)) (check-sat) (pop)
(push) (assert (= i 0)) (assert (= effect 1)) (assert (= (frame i) 3)) (assert (= next_selected 0)) (check-sat) (pop)
(push) (assert (= i 0)) (assert (= (frame i) 4)) (assert (= next_cleaned 1)) (check-sat) (pop)

; Closed-admission physical worker drain, arbitrary finite capacity.
; Atomic aggregate transitions; progress assumes a retirement/cancellation event occurs.
; No wall-clock bound, scheduler fairness or runtime refinement is claimed.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const running Int)
(declare-const cancelled Int)
(declare-const op Int)
(define-fun inv ((r Int) (c Int)) Bool
 (and (<= 0 r) (<= 0 c) (<= (+ r c) cap)))
(define-fun rank ((r Int) (c Int)) Int (+ (* 2 r) c))
; Admission is frozen. 1 cancel, 2 running exit, 3 cancelled exit.
(define-fun cancel () Bool (and (= op 1) (> running 0)))
(define-fun exit-running () Bool (and (= op 2) (> running 0)))
(define-fun exit-cancelled () Bool (and (= op 3) (> cancelled 0)))
(define-fun accepted () Bool (or cancel exit-running exit-cancelled))
(define-fun r2 () Int (- running (ite (or cancel exit-running) 1 0)))
(define-fun c2 () Int (+ cancelled (ite cancel 1 0) (- (ite exit-cancelled 1 0))))
(define-fun oldrank () Int (rank running cancelled))
(define-fun newrank () Int (rank r2 c2))
(assert (>= cap 0))
(assert (inv running cancelled))
; 1-10: invariant, bounded rank, terminal equivalence and step accounting.
(push)(assert (not (inv r2 c2)))(check-sat)(pop)
(push)(assert (or (< oldrank 0) (> oldrank (* 2 cap))))(check-sat)(pop)
(push)(assert (distinct (= oldrank 0) (= (+ running cancelled) 0)))(check-sat)(pop)
(push)(assert accepted)(assert (>= newrank oldrank))(check-sat)(pop)
(push)(assert cancel)(assert (distinct (+ r2 c2) (+ running cancelled)))(check-sat)(pop)
(push)(assert (or exit-running exit-cancelled))(assert (distinct (+ r2 c2) (- (+ running cancelled) 1)))(check-sat)(pop)
(push)(assert (not accepted))(assert (or (distinct r2 running) (distinct c2 cancelled)))(check-sat)(pop)
(push)(assert (= op 0))(assert accepted)(check-sat)(pop)
(push)(assert (> oldrank 0))(assert (not (or (> running 0) (> cancelled 0))))(check-sat)(pop)
(push)(assert (= oldrank 0))(assert accepted)(check-sat)(pop)
; 11-14: witnesses for each useful operation and denied stutter.
(push)(assert cancel)(check-sat)(pop)
(push)(assert exit-running)(check-sat)(pop)
(push)(assert exit-cancelled)(check-sat)(pop)
(push)(assert (> oldrank 0))(assert (= op 0))(assert (not accepted))(check-sat)(pop)

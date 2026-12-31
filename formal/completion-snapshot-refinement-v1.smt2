; MODEL_ONLY: arithmetic refinement of a serialized completion ledger snapshot.
; The ghost counts are phase populations; concrete counters are free/live/queued/active.
; No claim about synchronization, memory ordering, physical resource release or code translation.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const f Int)
(declare-const p Int)
(declare-const r Int)
(declare-const c Int)
(declare-const x Int)
(declare-const free Int)
(declare-const live Int)
(declare-const queued Int)
(declare-const active Int)
(declare-const sealed Bool)
(declare-const op Int)
(declare-const exhausted Bool)
(define-fun ghost ((a Int)(b Int)(d Int)(e Int)(g Int)) Bool
  (and (> n 0) (>= a 0) (>= b 0) (>= d 0) (>= e 0) (<= e 1) (>= g 0)
       (= (+ a b d e g) n)))
(define-fun relates ((a Int)(b Int)(d Int)(e Int)(g Int)(u Int)(v Int)(w Int)(z Int)) Bool
  (and (= a u) (= (+ b d e) v) (= d w) (= e z) (= g (- n u v))))
; reserve, publish, claim, cancel, finish, seal, stutter.
(define-fun legal () Bool (or
  (and (= op 0) (not sealed) (> f 0))
  (and (= op 1) (> p 0))
  (and (= op 2) (> r 0) (= c 0))
  (and (= op 3) (> p 0))
  (and (= op 4) (= c 1))
  (= op 5) (= op 6)))
(define-fun release () Bool (or (= op 3) (= op 4)))
(define-fun refund () Int (ite (and release (not exhausted)) 1 0))
(define-fun retire () Int (ite (and release exhausted) 1 0))
; Independently specified phase populations.
(define-fun fn () Int (+ f (ite (= op 0) (- 1) refund)))
(define-fun pn () Int (+ p (ite (= op 0) 1 (ite (or (= op 1) (= op 3)) (- 1) 0))))
(define-fun rn () Int (+ r (ite (= op 1) 1 (ite (= op 2) (- 1) 0))))
(define-fun cn () Int (ite (= op 2) 1 (ite (= op 4) 0 c)))
(define-fun xn () Int (+ x retire))
; Concrete counter updates used by the standalone implementations.
(define-fun freen () Int (ite (= op 0) (- free 1) (ite (and release (not exhausted)) (+ free 1) free)))
(define-fun liven () Int (ite (= op 0) (+ live 1) (ite release (- live 1) live)))
(define-fun queuedn () Int (ite (= op 1) (+ queued 1) (ite (= op 2) (- queued 1) queued)))
(define-fun activen () Int (ite (= op 2) 1 (ite (= op 4) 0 active)))
(define-fun sealedn () Bool (or sealed (= op 5)))
(define-fun snapReserved () Int (- liven queuedn activen))
(define-fun snapRetired () Int (- n freen liven))
(define-fun snapDrained () Bool (and sealedn (= liven 0) (= activen 0)))
; 1 initialization allows any already exhausted population.
(push)(assert (> n 0))(assert (>= x 0))(assert (<= x n))
(assert (not (and (ghost (- n x) 0 0 0 x) (relates (- n x) 0 0 0 x (- n x) 0 0 0))))(check-sat)(pop)
(assert (ghost f p r c x))(assert (relates f p r c x free live queued active))(assert legal)
; 2 ghost induction, 3 concrete counter refinement.
(push)(assert (not (ghost fn pn rn cn xn)))(check-sat)(pop)
(push)(assert (not (relates fn pn rn cn xn freen liven queuedn activen)))(check-sat)(pop)
; 4 reserved, 5 retired exact, 6 diagnostic terminal predicate exact.
(push)(assert (distinct snapReserved pn))(check-sat)(pop)
(push)(assert (distinct snapRetired xn))(check-sat)(pop)
(push)(assert (distinct snapDrained (and sealedn (= (+ pn rn cn) 0))))(check-sat)(pop)
; 7 no negative derived fields; 8 terminal absorption.
(push)(assert (or (< snapReserved 0) (< snapRetired 0) (< freen 0) (< queuedn 0) (< activen 0)))(check-sat)(pop)
(push)(assert sealed)(assert (= live 0))(assert (not snapDrained))(check-sat)(pop)
; 9 no recycling retired slots; 10 no new admission after seal.
(push)(assert (< snapRetired x))(check-sat)(pop)
(push)(assert sealed)(assert (= op 0))(check-sat)(pop)
; Nonvacuity: last-generation cancel, last-generation callback release, sealed live callback.
(push)(assert (= op 3))(assert exhausted)(check-sat)(pop)
(push)(assert (= op 4))(assert exhausted)(check-sat)(pop)
(push)(assert sealed)(assert (= op 2))(check-sat)(pop)
; Mutation witnesses: refund retired slot, omit running from reserved, ignore outstanding work.
(push)(assert release)(assert exhausted)(assert (distinct (- n (+ free 1) liven) xn))(check-sat)(pop)
(push)(assert (= op 2))(assert (distinct (- liven queuedn) pn))(check-sat)(pop)
(push)(assert sealed)(assert (> live 0))(assert (= op 6))(assert (distinct sealedn snapDrained))(check-sat)(pop)

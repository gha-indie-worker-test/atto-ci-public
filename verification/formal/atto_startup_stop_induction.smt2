; Arbitrary finite startup inventory, atomic committed-launch/STOP protocol.
; Physical outcome and exit authentication are trusted, not implemented here.
; A committed launch may complete after STOP; no new commitment may occur.
(set-logic ALL)
(declare-datatypes () ((S (st (u Int) (r Int) (f Int) (l Int) (e Int) (a Int) (k Int) (stopped Bool) (returned Bool)))))
(declare-const n Int)
(declare-const x S)
(declare-const y S)
(declare-const auth Bool)
(assert (> n 0))
(define-fun debt ((s S)) Int (+ (u s) (r s) (f s) (l s)))
(define-fun commits ((s S)) Int (+ (f s) (l s) (e s) (k s)))
(define-fun rank ((s S)) Int (+ (u s) (r s) (* 2 (f s)) (l s) (ite (returned s) 0 1)))
(define-fun inv ((s S)) Bool
 (and (>= (u s) 0) (>= (r s) 0) (>= (f s) 0) (>= (l s) 0) (>= (e s) 0) (>= (a s) 0) (>= (k s) 0)
 (= n (+ (debt s) (e s) (a s) (k s)))
 (=> (returned s) (and (stopped s) (= (debt s) 0)))))
(define-fun init () S (st n 0 0 0 0 0 0 false false))
(define-fun reserve ((s S)) S (st (- (u s) 1) (+ (r s) 1) (f s) (l s) (e s) (a s) (k s) (stopped s) (returned s)))
(define-fun commit ((s S)) S (st (u s) (- (r s) 1) (+ (f s) 1) (l s) (e s) (a s) (k s) (stopped s) (returned s)))
(define-fun success ((s S)) S (st (u s) (r s) (- (f s) 1) (+ (l s) 1) (e s) (a s) (k s) (stopped s) (returned s)))
(define-fun failure ((s S)) S (st (u s) (r s) (- (f s) 1) (l s) (e s) (a s) (+ (k s) 1) (stopped s) (returned s)))
(define-fun cancel-u ((s S)) S (st (- (u s) 1) (r s) (f s) (l s) (e s) (+ (a s) 1) (k s) (stopped s) (returned s)))
(define-fun cancel-r ((s S)) S (st (u s) (- (r s) 1) (f s) (l s) (e s) (+ (a s) 1) (k s) (stopped s) (returned s)))
(define-fun exit ((s S)) S (st (u s) (r s) (f s) (- (l s) 1) (+ (e s) 1) (a s) (k s) (stopped s) (returned s)))
(define-fun stop ((s S)) S (st (u s) (r s) (f s) (l s) (e s) (a s) (k s) true (returned s)))
(define-fun ret ((s S)) S (st (u s) (r s) (f s) (l s) (e s) (a s) (k s) (stopped s) true))
(define-fun step ((s S) (t S) (ok Bool)) Bool
 (or (and (not (stopped s)) (> (u s) 0) (= t (reserve s)))
     (and (not (stopped s)) (> (r s) 0) (= t (commit s)))
     (and ok (> (f s) 0) (= t (success s)))
     (and ok (> (f s) 0) (= t (failure s)))
     (and (stopped s) (> (u s) 0) (= t (cancel-u s)))
     (and (stopped s) (> (r s) 0) (= t (cancel-r s)))
     (and ok (stopped s) (> (l s) 0) (= t (exit s)))
     (and (not (stopped s)) (= t (stop s)))
     (and (stopped s) (not (returned s)) (= (debt s) 0) (= t (ret s)))))
; Constructive progress assumes authenticated physical outcomes are available.
(define-fun choose ((s S)) S
 (ite (> (u s) 0) (cancel-u s) (ite (> (r s) 0) (cancel-r s)
 (ite (> (f s) 0) (success s) (ite (> (l s) 0) (exit s) (ret s))))))
; 1 initialization; 2 induction; 3 STOP monotonicity; 4 return monotonicity.
(push)(assert (not (inv init)))(check-sat)(pop)
(push)(assert (inv x))(assert (step x y auth))(assert (not (inv y)))(check-sat)(pop)
(push)(assert (inv x))(assert (step x y auth))(assert (stopped x))(assert (not (stopped y)))(check-sat)(pop)
(push)(assert (inv x))(assert (step x y auth))(assert (returned x))(assert (not (returned y)))(check-sat)(pop)
; 5 no new launch commitments after STOP; 6 no new reservation after STOP.
(push)(assert (inv x))(assert (stopped x))(assert (step x y auth))(assert (distinct (commits x) (commits y)))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (step x y auth))(assert (> (r y) (r x)))(check-sat)(pop)
; 7 no debt increase; 8 late success retains debt; 9 unauthenticated physical changes denied.
(push)(assert (inv x))(assert (step x y auth))(assert (> (debt y) (debt x)))(check-sat)(pop)
(push)(assert (inv x))(assert (step x y auth))(assert (> (l y) (l x)))(assert (distinct (debt y) (debt x)))(check-sat)(pop)
(push)(assert (inv x))(assert (not auth))(assert (step x y auth))(assert (or (distinct (l y) (l x)) (distinct (k y) (k x)) (distinct (e y) (e x))))(check-sat)(pop)
; 10 nonnegative rank; 11 every post-STOP progress step reduces it.
(push)(assert (inv x))(assert (< (rank x) 0))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (step x y auth))(assert (>= (rank y) (rank x)))(check-sat)(pop)
; 12 rank-zero terminal equivalence; 13 constructive unit decrement; 14 no steps after return.
(push)(assert (inv x))(assert (stopped x))(assert (distinct (= (rank x) 0) (and (returned x) (= (debt x) 0))))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (> (rank x) 0))(assert (or (not (step x (choose x) true)) (distinct (rank (choose x)) (- (rank x) 1))))(check-sat)(pop)
(push)(assert (inv x))(assert (returned x))(assert (step x y auth))(check-sat)(pop)
; 15 post-STOP in-flight launch cannot be cancelled as an uncommitted reservation.
(push)(assert (inv x))(assert (stopped x))(assert (step x y auth))(assert (< (f y) (f x)))(assert (> (a y) (a x)))(check-sat)(pop)
; Five SAT invariant-state witnesses, not reachability claims.
(push)(assert (inv x))(assert (stopped x))(assert (> (f x) 0))(assert (step x (success x) true))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (> (f x) 0))(assert (step x (failure x) true))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (> (r x) 0))(assert (step x (cancel-r x) false))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (> (l x) 0))(assert (step x (exit x) true))(check-sat)(pop)
(push)(assert (inv x))(assert (stopped x))(assert (not (returned x)))(assert (= (debt x) 0))(assert (step x (ret x) false))(check-sat)(pop)

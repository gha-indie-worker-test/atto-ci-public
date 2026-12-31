; Two concurrent read leases for one owner, globally monotonic token IDs.
; Atomic abstract steps; no pointer or implementation/memory-order refinement.
(set-logic ALL)
(define-fun maxid () Int 18446744073709551615)
(declare-datatype S ((mk (high Int) (gen Int) (a Int) (b Int) (qa Int) (qb Int))))
(define-fun valid ((s S)) Bool
 (and (<= 0 (high s) maxid) (<= 1 (gen s) maxid)
      (<= 0 (a s) (high s)) (<= 0 (b s) (high s))
      (=> (> (a s) 0) (distinct (a s) (b s)))
      (ite (= (a s) 0) (= (qa s) 0) (> (qa s) 0))
      (ite (= (b s) 0) (= (qb s) 0) (> (qb s) 0))))
(define-fun initial () S (mk 0 1 0 0 0 0))
(define-fun grant-a ((s S) (q Int)) S
 (ite (and (= (a s) 0) (< (high s) maxid) (> q 0))
   (mk (+ (high s) 1) (gen s) (+ (high s) 1) (b s) q (qb s)) s))
(define-fun release-a-ok ((s S) (id Int) (g Int) (q Int)) Bool
 (and (> (a s) 0) (= id (a s)) (= g (gen s)) (= q (qa s))))
(define-fun release-a ((s S) (id Int) (g Int) (q Int)) S
 (ite (release-a-ok s id g q) (mk (high s) (gen s) 0 (b s) 0 (qb s)) s))
(define-fun swap ((s S)) S (mk (high s) (gen s) (b s) (a s) (qb s) (qa s)))
(define-fun grant-b ((s S) (q Int)) S (swap (grant-a (swap s) q)))
(define-fun release-b ((s S) (id Int) (g Int) (q Int)) S (swap (release-a (swap s) id g q)))
(define-fun recycle ((s S)) S
 (ite (and (= (a s) 0) (= (b s) 0) (< (gen s) maxid))
   (mk (high s) (+ (gen s) 1) 0 0 0 0) s))
(declare-const s S)
(declare-const id Int)
(declare-const g Int)
(declare-const q Int)
; Inductive obligations.
(push) (assert (not (valid initial))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (grant-a s q))))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (grant-b s q))))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (release-a s id g q))))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (release-b s id g q))))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (recycle s))))) (check-sat) (pop)
; Isolation, stale and saturated authorities.
(push) (assert (and (valid s) (or (distinct (b (release-a s id g q)) (b s)) (distinct (qb (release-a s id g q)) (qb s))))) (check-sat) (pop)
(push) (assert (and (valid s) (> (b s) 0) (release-a-ok s (b s) (gen s) (qa s)))) (check-sat) (pop)
(push) (assert (and (valid s) (= (high s) maxid) (distinct (grant-a s q) s))) (check-sat) (pop)
(push) (assert (and (valid s) (or (> (a s) 0) (> (b s) 0)) (distinct (recycle s) s))) (check-sat) (pop)
(push) (assert (and (valid s) (release-a-ok s id g q) (release-a-ok (grant-a (release-a s id g q) q) id g q))) (check-sat) (pop)
; Deliberately broken allocation and release variants admit counterexamples.
(push) (assert (and (valid s) (= (a s) 0) (> (b s) 0) (not (valid (mk (high s) (gen s) (b s) (b s) 1 (qb s)))))) (check-sat) (pop)
(push) (assert (and (valid s) (> (b s) 0) (not (release-a-ok s (b s) (gen s) (qa s))))) (check-sat) (pop)
; Reachability: both read leases coexist, releasing A leaves B, then retirement.
(push) (assert (let ((both (grant-b (grant-a initial 10) 20))) (and (= (a both) 1) (= (b both) 2) (= (b (release-a both 1 1 10)) 2) (= (gen (recycle (release-b (release-a both 1 1 10) 2 1 20))) 2)))) (check-sat) (pop)

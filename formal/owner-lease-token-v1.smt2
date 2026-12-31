; Single outstanding lease, monotonic u64 token and owner generation.
; Model only: no concurrent memory-order, pointers, multi-owner refinement or liveness.
(set-logic ALL)
(define-fun maxid () Int 18446744073709551615)
(declare-datatype S ((mk (high Int) (gen Int) (live Bool) (scope Int) (thread Int))))
(define-fun valid ((s S)) Bool
 (and (<= 0 (high s) maxid) (<= 1 (gen s) maxid)
  (ite (live s) (and (> (high s) 0) (> (scope s) 0) (> (thread s) 0))
   (and (= (scope s) 0) (= (thread s) 0)))))
(define-fun initial () S (mk 0 1 false 0 0))
(define-fun grant-ok ((s S) (q Int) (t Int)) Bool
 (and (not (live s)) (< (high s) maxid) (> q 0) (> t 0)))
(define-fun release-ok ((s S) (id Int) (g Int) (q Int) (t Int)) Bool
 (and (live s) (= id (high s)) (= g (gen s)) (= q (scope s)) (= t (thread s))))
(define-fun recycle-ok ((s S)) Bool (and (not (live s)) (< (gen s) maxid)))
(define-fun grant ((s S) (q Int) (t Int)) S
 (ite (grant-ok s q t) (mk (+ (high s) 1) (gen s) true q t) s))
(define-fun release ((s S) (id Int) (g Int) (q Int) (t Int)) S
 (ite (release-ok s id g q t) (mk (high s) (gen s) false 0 0) s))
(define-fun recycle ((s S)) S
 (ite (recycle-ok s) (mk (high s) (+ (gen s) 1) false 0 0) s))
(declare-const s S)
(declare-const id Int)
(declare-const g Int)
(declare-const q Int)
(declare-const t Int)
; Base and inductive preservation (all integer inputs).
(push) (assert (not (valid initial))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (grant s q t))))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (release s id g q t))))) (check-sat) (pop)
(push) (assert (and (valid s) (not (valid (recycle s))))) (check-sat) (pop)
; Token/generation monotonicity, saturation, and exact authority.
(push) (assert (and (valid s) (or (< (high (grant s q t)) (high s)) (< (gen (recycle s)) (gen s))))) (check-sat) (pop)
(push) (assert (and (valid s) (= (high s) maxid) (distinct (grant s q t) s))) (check-sat) (pop)
(push) (assert (and (valid s) (= (gen s) maxid) (distinct (recycle s) s))) (check-sat) (pop)
(push) (assert (and (valid s) (release-ok s id g q t) (or (< id (high s)) (distinct g (gen s)) (distinct q (scope s)) (distinct t (thread s))))) (check-sat) (pop)
(push) (assert (and (valid s) (release-ok s id g q t) (release-ok (release s id g q t) id g q t))) (check-sat) (pop)
(push) (assert (and (valid s) (release-ok s id g q t) (grant-ok (release s id g q t) q t) (release-ok (grant (release s id g q t) q t) id g q t))) (check-sat) (pop)
(push) (assert (and (valid s) (live s) (distinct (recycle s) s))) (check-sat) (pop)
; Mutations: wrap, stale token, omitted generation and scope checks.
(push) (assert (and (valid s) (= (high s) maxid) (not (live s)) (not (valid (mk (+ (high s) 1) (gen s) true 1 1))))) (check-sat) (pop)
(push) (assert (and (valid s) (live s) (> (high s) 1) (= id (- (high s) 1)) (= g (gen s)) (= q (scope s)) (= t (thread s)) (not (release-ok s id g q t)))) (check-sat) (pop)
(push) (assert (and (valid s) (live s) (= id (high s)) (< g (gen s)) (= q (scope s)) (= t (thread s)) (not (release-ok s id g q t)))) (check-sat) (pop)
(push) (assert (and (valid s) (live s) (= id (high s)) (= g (gen s)) (distinct q (scope s)) (= t (thread s)) (not (release-ok s id g q t)))) (check-sat) (pop)
; Nonvacuity: normal grant/release/recycle and regrant.
(push) (assert (and (release-ok (grant initial 1 1) 1 1 1 1) (= (gen (recycle (release (grant initial 1 1) 1 1 1 1))) 2) (= (high (grant (recycle (release (grant initial 1 1) 1 1 1 1)) 1 1)) 2))) (check-sat) (pop)

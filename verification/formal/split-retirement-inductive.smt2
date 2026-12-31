; Abstract inductive safety for arbitrary nonnegative counts, not native refinement.
(set-logic QF_LIA)
(declare-const c Bool)
(declare-const p Bool)
(declare-const m Bool)
(declare-const o Bool)
(declare-const e Int)
(declare-const t Int)
(declare-const b Int)
(declare-const w Int)
(declare-const a Int)
; actions: close=0, acquire/release execution=1/2, turn=3/4,
; borrow=5/6, weak=7/8, retire payload=9, drop owner=10, retire metadata=11.
(assert (and (<= 0 a) (<= a 11)))
(define-fun inv ((C Bool) (P Bool) (M Bool) (O Bool) (E Int) (T Int) (B Int) (W Int)) Bool
 (and (>= E 0) (>= T 0) (>= B 0) (>= W 0) (<= T E)
      (=> (not P) (and C (= E 0) (= T 0) (= B 0)))
      (=> P O)
      (=> (not M) (and (not O) (= E 0) (= W 0)))
      (=> O M)))
(define-fun payload-ready () Bool (and c p (= e 0) (= t 0) (= b 0)))
(define-fun metadata-ready () Bool (and m (not o) (= e 0) (= w 0)))
(define-fun allowed () Bool
 (or (and (= a 0) o (not c))
     (and (= a 1) o p (not c)) (and (= a 2) (> e t))
     (and (= a 3) o p (not c) (< t e)) (and (= a 4) (> t 0))
     (and (= a 5) p (not c) (> t 0)) (and (= a 6) (> b 0))
     (and (= a 7) m (or (and o (not c)) (> w 0)))
     (and (= a 8) (> w 0)) (and (= a 9) payload-ready)
     (and (= a 10) o (not p)) (and (= a 11) metadata-ready)))
(define-fun hit ((k Int)) Bool (and allowed (= a k)))
(define-fun cn () Bool (or c (hit 0)))
(define-fun pn () Bool (and p (not (hit 9))))
(define-fun mn () Bool (and m (not (hit 11))))
(define-fun on () Bool (and o (not (hit 10))))
(define-fun en () Int (+ e (ite (hit 1) 1 0) (ite (hit 2) (- 1) 0)))
(define-fun tn () Int (+ t (ite (hit 3) 1 0) (ite (hit 4) (- 1) 0)))
(define-fun bn () Int (+ b (ite (hit 5) 1 0) (ite (hit 6) (- 1) 0)))
(define-fun wn () Int (+ w (ite (hit 7) 1 0) (ite (hit 8) (- 1) 0)))
; Base case: initial owner with both domains and no credits.
(push) (assert (not (inv false true true true 0 0 0 0))) (check-sat) (pop)
(assert (inv c p m o e t b w))
; Inductive step for every action, without a finite bound on counts.
(push) (assert (not (inv cn pn mn on en tn bn wn))) (check-sat) (pop)
; Denied operations are unchanged.
(push) (assert (not allowed))
(assert (or (distinct c cn) (distinct p pn) (distinct m mn) (distinct o on)
            (distinct e en) (distinct t tn) (distinct b bn) (distinct w wn)))
(check-sat) (pop)
; Closure excludes new physical credits and is monotonic.
(push) (assert c) (assert (or (not cn) (> en e) (> tn t) (> bn b))) (check-sat) (pop)
; Payload release cannot consume metadata or weak handles or release credits.
(push) (assert p) (assert (not pn))
(assert (or (not payload-ready) (distinct m mn) (distinct w wn)
            (distinct e en) (distinct t tn) (distinct b bn))) (check-sat) (pop)
; Metadata release cannot occur with any owner, execution or weak handle.
(push) (assert m) (assert (not mn)) (assert (not metadata-ready)) (check-sat) (pop)
; Each actual physical drain after closure decreases aggregate rank by one.
(push) (assert c) (assert (or (hit 2) (hit 4) (hit 6)))
(assert (not (= (+ en tn bn) (- (+ e t b) 1)))) (check-sat) (pop)
; No dead end for a closed actor with positive physical rank, if drain is chosen.
(push) (assert c) (assert (> (+ e t b) 0))
(assert (not (or (> e t) (> t 0) (> b 0)))) (check-sat) (pop)
; Nonvacuity: weak metadata survives payload retirement.
(push) (assert (= a 9)) (assert c) (assert p) (assert m) (assert o)
(assert (= e 0)) (assert (= t 0)) (assert (= b 0)) (assert (> w 0))
(assert (and (not pn) mn (> wn 0))) (check-sat) (pop)
; Nonvacuity: metadata can retire after the owner and all handles are gone.
(push) (assert (= a 11)) (assert metadata-ready) (assert (not mn)) (check-sat) (pop)

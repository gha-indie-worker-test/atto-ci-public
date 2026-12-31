; Abstract atomic storage ownership. Not a C pointer or allocator refinement proof.
(set-logic QF_LIA)
(declare-const mode Int)
(declare-const alloc Int)
(declare-const freed Int)
(declare-const op Int)
(declare-const successes Int)
; mode: 0 inactive, 1 borrowed, 2 owned.
; op: 0 valid borrowed init, 1 valid owned init, 2 failed owned init, 3 destroy, 4 invalid init, 5 ordinary operation.
(assert (and (<= 0 op) (<= op 5) (<= 0 successes) (<= successes 5)))
(define-fun inv ((M Int) (A Int) (F Int)) Bool
 (and (<= 0 M) (<= M 2) (>= A 0) (>= F 0) (= (- A F) (ite (= M 2) 6 0))))
(define-fun borrow () Bool (and (= mode 0) (= op 0)))
(define-fun own () Bool (and (= mode 0) (= op 1)))
(define-fun fail () Bool (and (= mode 0) (= op 2)))
(define-fun destroy () Bool (= op 3))
(define-fun mn () Int (ite destroy 0 (ite borrow 1 (ite own 2 mode))))
(define-fun an () Int (+ alloc (ite own 6 (ite fail successes 0))))
(define-fun fn () Int (+ freed (ite (and destroy (= mode 2)) 6 (ite fail successes 0))))
(push) (assert (not (inv 0 0 0))) (check-sat) (pop)
(assert (inv mode alloc freed))
(push) (assert (not (inv mn an fn))) (check-sat) (pop)
; Borrowing and borrowed destruction neither allocate nor free.
(push) (assert (or borrow (and destroy (= mode 1))))
(assert (or (distinct an alloc) (distinct fn freed))) (check-sat) (pop)
; Failed construction returns every acquired allocation and remains inactive.
(push) (assert fail) (assert (or (distinct mn 0) (distinct (- an alloc) (- fn freed)))) (check-sat) (pop)
; Repeated destruction of inactive storage is allocation-neutral.
(push) (assert destroy) (assert (= mode 0))
(assert (or (distinct mn 0) (distinct an alloc) (distinct fn freed))) (check-sat) (pop)
; Invalid initialization and ordinary operations do not alter ownership accounting.
(push) (assert (or (= op 4) (= op 5)))
(assert (or (distinct mn mode) (distinct an alloc) (distinct fn freed))) (check-sat) (pop)
; Owned destruction releases exactly six allocations.
(push) (assert destroy) (assert (= mode 2))
(assert (or (distinct mn 0) (distinct (- fn freed) 6))) (check-sat) (pop)
; Witnesses for borrowing, partial initialization failure, and owned destruction.
(push) (assert borrow) (assert (= mn 1)) (check-sat) (pop)
(push) (assert fail) (assert (= successes 5)) (assert (= an fn)) (check-sat) (pop)
(push) (assert destroy) (assert (= mode 2)) (assert (= an fn)) (check-sat) (pop)

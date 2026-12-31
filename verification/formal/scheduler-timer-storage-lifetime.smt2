; Abstract serialized scheduler bootstrap and physical retirement contract.
; Not pthread, pointer lifetime or native implementation refinement.
(set-logic QF_LIA)
(declare-const mode Int)
(declare-const closed Bool)
(declare-const joined Bool)
(declare-const pending Int)
(declare-const acquired Int)
(declare-const released Int)
(declare-const op Int)
; modes 0 unconfigured, 1 owned, 2 borrowed, 3 destroyed.
; ops 0 owned configure, 1 borrowed configure, 2 failed configure,
; 3 admit, 4 settle, 5 retire, 6 join, 7 destroy.
(assert (and (<= 0 op) (<= op 7)))
(define-fun inv ((M Int) (C Bool) (J Bool) (P Int) (A Int) (R Int)) Bool
 (and (<= 0 M) (<= M 3) (>= P 0) (>= A 0) (>= R 0)
      (= (- A R) (ite (= M 1) 7 0))
      (=> (or (= M 0) (= M 3)) (= P 0))
      (=> J (and C (= P 0))) (=> (= M 3) J)))
(define-fun own () Bool (and (= op 0) (= mode 0) (not closed)))
(define-fun borrow () Bool (and (= op 1) (= mode 0) (not closed)))
(define-fun admit () Bool (and (= op 3) (not closed) (or (= mode 1) (= mode 2))))
(define-fun settle () Bool (and (= op 4) (> pending 0)))
(define-fun retire () Bool (and (= op 5) (not closed)))
(define-fun join () Bool (and (= op 6) closed (= pending 0) (not joined)))
(define-fun destroy () Bool (and (= op 7) joined (distinct mode 3)))
(define-fun mn () Int (ite destroy 3 (ite own 1 (ite borrow 2 mode))))
(define-fun cn () Bool (or closed retire))
(define-fun jn () Bool (or joined join))
(define-fun pn () Int (+ pending (ite admit 1 0) (ite settle (- 1) 0)))
(define-fun an () Int (+ acquired (ite own 7 0)))
(define-fun rn () Int (+ released (ite (and destroy (= mode 1)) 7 0)))
; The caller may reuse borrowed backing only after the scheduler returns it.
(define-fun backing-leased () Bool (= mode 2))
(define-fun backing-leased-next () Bool (= mn 2))
(push) (assert (not (inv 0 false false 0 0 0))) (check-sat) (pop)
(assert (inv mode closed joined pending acquired released))
(push) (assert (not (inv mn cn jn pn an rn))) (check-sat) (pop)
; Failure/denial leaves abstract published configuration unchanged.
(push) (assert (= op 2)) (assert (or (distinct mn mode) (distinct an acquired) (distinct rn released))) (check-sat) (pop)
; No new admissions or configurations after closure.
(push) (assert closed) (assert (or (not cn) (> pn pending) own borrow)) (check-sat) (pop)
; Borrowed backing remains leased until successful physical destruction.
(push) (assert backing-leased) (assert (not backing-leased-next)) (assert (not (and destroy joined (= pending 0)))) (check-sat) (pop)
; Borrowed destruction never releases scheduler-owned allocations.
(push) (assert destroy) (assert (= mode 2)) (assert (distinct rn released)) (check-sat) (pop)
; Owned destruction releases all seven wheel allocation requests.
(push) (assert destroy) (assert (= mode 1)) (assert (distinct (- rn released) 7)) (check-sat) (pop)
; Logical retire does not release an existing lease or pending resources.
(push) (assert retire) (assert (or (distinct mn mode) (distinct pn pending) (distinct rn released))) (check-sat) (pop)
; Destroy cannot succeed before join or while pending work remains.
(push) (assert destroy) (assert (or (not joined) (> pending 0))) (check-sat) (pop)
; Witnesses for borrowed, retained-after-STOP, physical return.
(push) (assert borrow) (assert backing-leased-next) (check-sat) (pop)
(push) (assert retire) (assert backing-leased) (assert (> pending 0)) (assert backing-leased-next) (check-sat) (pop)
(push) (assert destroy) (assert backing-leased) (assert (not backing-leased-next)) (check-sat) (pop)

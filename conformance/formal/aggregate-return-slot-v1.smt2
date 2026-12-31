; Candidate HOST_ONLY return-slot publication/arena arithmetic model.
; Exact mathematical integers model u64 addresses with a representable
; exclusive limit; fixed 16-byte alignment is a proof instance, not an ABI.
(set-logic QF_LIA)
(define-fun max-u64 () Int 18446744073709551615)
(declare-const base Int)
(declare-const cursor Int)
(declare-const limit Int)
(declare-const size Int)
(declare-const current Int)
(declare-const requested Int)
(declare-const kind Int) ; 0 Unit, 1 Tuple, 2 Record, 3 Map
(declare-const arity Int)
(declare-const ready Bool)
(declare-const failed Bool)
(declare-const occupied Bool)
(assert (<= 0 base cursor limit max-u64))
(assert (<= 0 size max-u64))
(assert (and (>= current 1) (>= requested 0))) ; 0 reserved managed fallback
(assert (<= 0 kind 3))
(assert (>= arity 0))
(assert (=> (= kind 0) (and (= arity 0) (= size 0))))
(define-fun aligned () Int (* 16 (div (+ cursor 15) 16)))
(define-fun room () Bool (or (= size 0) (<= (+ aligned size) limit)))
(define-fun commit () Bool
  (and ready (not failed) (not occupied) (= requested current) room))
(define-fun next-cursor () Int (ite (and commit (> size 0)) (+ aligned size) cursor))
(define-fun published () Bool (or occupied commit))
(define-fun out-kind () Int (ite commit kind (- 1)))
(define-fun out-arity () Int (ite commit arity (- 1)))
(define-fun out-domain () Int (ite commit current (- 1)))
; Safety obligations. Each counterexample must be UNSAT.
(push)(assert (not (<= cursor next-cursor limit max-u64)))(check-sat)(pop)
(push)(assert commit)(assert (> size 0))(assert (or (< aligned cursor) (not (= (mod aligned 16) 0)) (> (+ aligned size) limit)))(check-sat)(pop)
(push)(assert (= size 0))(assert (not (= next-cursor cursor)))(check-sat)(pop)
(push)(assert (not commit))(assert (or (not (= next-cursor cursor)) (not (= published occupied))))(check-sat)(pop)
(push)(assert commit)(assert (or (not ready) failed occupied (not room)))(check-sat)(pop)
(push)(assert commit)(assert (or (not (= out-domain requested)) (= out-domain 0)))(check-sat)(pop)
(push)(assert commit)(assert (or (not (= out-kind kind)) (not (= out-arity arity))))(check-sat)(pop)
(push)(assert commit)(assert (= size 0))(assert (= kind 1))(assert (> arity 0))(assert (or (= out-kind 0) (= out-arity 0)))(check-sat)(pop)
; Nonvacuity and weakened-rule controls. Each must be SAT.
(push)(assert commit)(assert (= size 0))(assert (= kind 1))(assert (= arity 1))(check-sat)(pop)
(push)(assert commit)(assert (> size 0))(assert (> aligned cursor))(check-sat)(pop)
; Raw capacity check ignores alignment padding.
(push)(assert (> size 0))(assert (<= (+ cursor size) limit))(assert (> (+ aligned size) limit))(check-sat)(pop)
; Checking just requested nonnegative would admit reserved managed domain.
(push)(assert ready)(assert (not failed))(assert (not occupied))(assert room)(assert (= requested 0))(assert (not commit))(check-sat)(pop)
; Dropping readiness permits publication before staging has completed.
(push)(assert (not ready))(assert (not failed))(assert (not occupied))(assert (= requested current))(assert room)(assert (not commit))(check-sat)(pop)
; Treating logical arity as zero whenever physical width is zero erases slots.
(push)(assert commit)(assert (= kind 1))(assert (= size 0))(assert (> arity 0))(check-sat)(pop)

; Proposed signed-i64 range matcher reference, NOT production compiler refinement.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const lo (_ BitVec 64))
(declare-const hi (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const kind-ok Bool)
(declare-const selected Bool)
(declare-const failed Bool)
(declare-const predicate-error Bool)
(declare-const guard-error Bool)
(declare-const guard-true Bool)
(define-fun valid () Bool (bvsle lo hi))
(define-fun range () Bool (and kind-ok valid (bvsle lo x) (bvsle x hi)))
(define-fun lowered () Bool (ite (and kind-ok valid) (not (or (bvslt x lo) (bvsgt x hi))) false))
(define-fun overlap () Bool (and valid (bvsle a b) (bvsle lo b) (bvsle a hi)))
(define-fun witness () (_ BitVec 64) (ite (bvsge lo a) lo a))
(define-fun reached () Bool (and (not selected) (not failed)))
(define-fun guarded () Bool (and reached range (not predicate-error)))
(define-fun choose () Bool (and guarded guard-true (not guard-error)))
(define-fun error () Bool (or failed (and reached predicate-error) (and guarded guard-error)))
; 12 UNSAT obligations: lowering, invalid interval, endpoints, overlap witness,
; overlap completeness, priority, failure, guard and signed zero boundary.
(push)(assert (distinct range lowered))(check-sat)(pop)
(push)(assert (not valid))(assert range)(check-sat)(pop)
(push)(assert (not kind-ok))(assert range)(check-sat)(pop)
(push)(assert kind-ok)(assert valid)(assert (= x lo))(assert (not range))(check-sat)(pop)
(push)(assert kind-ok)(assert valid)(assert (= x hi))(assert (not range))(check-sat)(pop)
(push)(assert overlap)(assert (not (and (bvsle lo witness) (bvsle witness hi) (bvsle a witness) (bvsle witness b))))(check-sat)(pop)
(push)(assert range)(assert (bvsle a x))(assert (bvsle x b))(assert (not overlap))(check-sat)(pop)
(push)(assert selected)(assert choose)(check-sat)(pop)
(push)(assert failed)(assert choose)(check-sat)(pop)
(push)(assert choose)(assert error)(check-sat)(pop)
(push)(assert reached)(assert predicate-error)(assert (not error))(check-sat)(pop)
(push)(assert kind-ok)(assert (= lo #x8000000000000000))(assert (= hi #x7fffffffffffffff))(assert (not range))(check-sat)(pop)
; 6 SAT weakened-gate witnesses.
; unsigned comparisons misclassify signed ranges crossing zero
(push)(assert kind-ok)(assert valid)(assert range)(assert (not (and (bvule lo x) (bvule x hi))))(check-sat)(pop)
; exclusive endpoint changes inclusive semantics
(push)(assert kind-ok)(assert range)(assert (= x hi))(assert (not (bvslt x hi)))(check-sat)(pop)
; hi+1 transformation wraps at maximum
(push)(assert kind-ok)(assert range)(assert (= hi #x7fffffffffffffff))(assert (not (bvslt x (bvadd hi #x0000000000000001))))(check-sat)(pop)
; truncated i32 equality accepts a different i64
(push)(assert (distinct x a))(assert (= ((_ extract 31 0) x) ((_ extract 31 0) a)))(check-sat)(pop)
; ignored earlier selection runs a later predicate
(push)(assert selected)(assert (not failed))(assert range)(assert (not predicate-error))(assert guard-true)(assert (not guard-error))(assert (not choose))(check-sat)(pop)
; ignored predicate failure wrongly selects
(push)(assert reached)(assert range)(assert predicate-error)(assert guard-true)(assert (not guard-error))(assert error)(assert (not choose))(check-sat)(pop)

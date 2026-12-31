; Abstract scalar descriptor matching, exact signed 64-bit identity.
; No claims about production code, runtime allocation or nominal/interface tests.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const is-int Bool)
(declare-const type-arm Bool)
(declare-const nested Bool)
(declare-const selected Bool)
(define-fun eq-a () Bool (= x a))
(define-fun eq-b () Bool (= x b))
(define-fun eq-c () Bool (= x c))
; Independent logical source predicate and candidate branch form.
(define-fun source () Bool (and is-int (ite type-arm true (or eq-a (and nested eq-b)))))
(define-fun lower () Bool (ite is-int (ite type-arm true (ite eq-a true (and nested eq-b))) false))
(push)(assert (not (= source lower)))(check-sat)(pop)
; A nested descriptor is one array element: the next descriptor must not leak in.
(push)(assert (and is-int (not type-arm) (not eq-a) (not eq-b) eq-c))(assert source)(check-sat)(pop)
; Membership over the two elements is their aggregate, not an index operation.
(define-fun aggregate () Bool (and is-int (or type-arm eq-a (and nested eq-b) eq-c)))
(push)(assert (not (= aggregate (or source (and is-int eq-c)))))(check-sat)(pop)
; Once selected, no subsequent arm can commit even if the predicate matches.
(define-fun commit () Bool (and (not selected) lower))
(push)(assert (and selected commit))(check-sat)(pop)
; Exact i64 equality cannot confuse two distinct 64-bit values.
(push)(assert (distinct x a))(assert eq-a)(check-sat)(pop)
; SAT weakened controls: wrong flattened index, truncation to i32, dropped kind gate,
; and missing selection gate.
(push)(assert (and is-int (not type-arm) (not eq-a) (not eq-b) eq-c aggregate (not source)))(check-sat)(pop)
(push)(assert (and (distinct x a) (= ((_ extract 31 0) x) ((_ extract 31 0) a))))(check-sat)(pop)
(push)(assert (and (not is-int) eq-a (not source)))(check-sat)(pop)
(push)(assert (and selected lower (not commit)))(check-sat)(pop)

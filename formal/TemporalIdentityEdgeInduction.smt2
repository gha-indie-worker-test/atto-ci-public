; Eight two-bit immutable affine loan identities, normal and exceptional edges.
; Validity/authentication and complete typed effect/edge inventory are premises.
; A different identity has independent release authority, not necessarily a
; different object. Unknown/suspend/exception may arbitrarily change actual
; facts, so erase all proof facts. No exception cleanup or concurrency proof.
(set-logic QF_BV)
(define-fun subset ((m (_ BitVec 16)) (a (_ BitVec 16))) Bool (= (bvand m a) m))
(define-fun valid ((v (_ BitVec 16))) Bool
 (= (bvand (bvlshr v #x0001) #x5555) (bvand (bvand (bvlshr v #x0001) #x5555) v)))
(declare-const fact (_ BitVec 16))
(declare-const actual (_ BitVec 16))
(declare-const successor (_ BitVec 16))
(declare-const other (_ BitVec 16))
(declare-const id (_ BitVec 16))
(declare-const other_id (_ BitVec 16))
(declare-const op (_ BitVec 4))
(declare-const exceptional Bool)
(assert (and (valid fact) (valid actual) (valid successor) (valid other)
 (bvule id #x0007) (bvule other_id #x0007) (bvule op #x8)))
(define-fun shift () (_ BitVec 16) (bvshl id #x0001))
(define-fun readbit () (_ BitVec 16) (bvshl #x0001 shift))
(define-fun writebit () (_ BitVec 16) (bvshl #x0002 shift))
(define-fun mask () (_ BitVec 16) (bvor readbit writebit))
(define-fun without ((v (_ BitVec 16))) (_ BitVec 16) (bvand v (bvnot mask)))
(define-fun lane ((v (_ BitVec 16))) (_ BitVec 16) (bvand v mask))
; 0 read,1 write,2 acquireR,3 acquireW,4 release,5 unknown,6 suspend,7 stop,8 pure.
(define-fun havoc () Bool (or exceptional (= op #x5) (= op #x6)))
(define-fun transition () Bool
 (or havoc
 (and (= (without successor) (without actual))
  (ite (= op #x0) (and (distinct (bvand actual readbit) #x0000) (= successor actual))
  (ite (= op #x1) (and (= (lane actual) mask) (= successor actual))
  (ite (= op #x2) (and (= (lane actual) #x0000) (= (lane successor) readbit))
  (ite (= op #x3) (and (= (lane actual) #x0000) (= (lane successor) mask))
  (ite (= op #x4) (= (lane successor) #x0000)
  (= successor actual)))))))))
(define-fun post () (_ BitVec 16)
 (ite havoc #x0000
 (ite (= op #x0) (bvor fact readbit)
 (ite (or (= op #x1) (= op #x3)) (bvor (without fact) mask)
 (ite (= op #x2) (bvor (without fact) readbit)
 (ite (= op #x4) (without fact) fact))))))
(define-fun othermask () (_ BitVec 16) (bvshl #x0003 (bvshl other_id #x0001)))
; 9 safety obligations
(push)(assert (subset fact actual))(assert transition)(assert (not (subset post successor)))(check-sat)(pop)
(push)(assert (not (valid post)))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (distinct (bvand fact readbit) #x0000))(assert (= (bvand actual readbit) #x0000))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (distinct (bvand fact writebit) #x0000))(assert (distinct (lane actual) mask))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (not (subset (bvand fact other) actual)))(check-sat)(pop)
(push)(assert (not (valid (bvand fact other))))(check-sat)(pop)
(push)(assert exceptional)(assert (distinct post #x0000))(check-sat)(pop)
(push)(assert (not exceptional))(assert (= op #x4))(assert (distinct id other_id))
(assert (distinct (bvand post othermask) (bvand fact othermask)))(check-sat)(pop)
(push)(assert (not (subset #x0000 actual)))(check-sat)(pop)
; 5 mutation witnesses: unsafe exceptional propagation, union, cross-ID
; confusion, read-to-write upgrade, stale fact after release.
(push)(assert exceptional)(assert (subset fact actual))(assert (not (subset fact successor)))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (not (subset (bvor fact other) actual)))(check-sat)(pop)
(push)(assert (distinct id other_id))(assert (subset fact actual))
(assert (distinct (bvand fact othermask) #x0000))(assert (= (lane actual) #x0000))(check-sat)(pop)
(push)(assert (not exceptional))(assert (= op #x2))(assert transition)(assert (not (subset (bvor (without fact) mask) successor)))(check-sat)(pop)
(push)(assert (not exceptional))(assert (= op #x4))(assert transition)(assert (subset fact actual))(assert (not (subset fact successor)))(check-sat)(pop)

; Abstract single-arm source semantics vs a candidate explicit MIR control flow.
; Not a proof of existing compiler code or actual memory provenance.
; Terminal results: 0 continue, 1 select, 2 index error, 3 loan error, 4 guard error.
; Shape: 0 discard/tag-only, 1 nested predicate, 2 payload binder.
; Guard: 0 absent, 1 false, 2 true, 3 error.
(set-logic QF_LIA)
(declare-const shape Int)
(declare-const guard Int)
(declare-const index-ok Bool)
(declare-const family-ok Bool)
(declare-const tag-ok Bool)
(declare-const nested-ok Bool)
(declare-const loan-ok Bool)
(assert (and (<= 0 shape) (<= shape 2) (<= 0 guard) (<= guard 3)))
; Source arm relation expressed by prioritized cases.
(define-fun src-result () Int
 (ite (not index-ok) 2
 (ite (not (and family-ok tag-ok)) 0
 (ite (and (= shape 1) (not nested-ok)) 0
 (ite (and (= shape 2) (not loan-ok)) 3
 (ite (= guard 3) 4 (ite (= guard 1) 0 1)))))))
; Trace tokens encoded as base-16 digits: index=1 family=2 tag=3
; project=4 nested=5 acquire=6 guard=7 release=8 select=9.
; Source trace table: exact ordered semantic effects, not just outcome.
(define-fun src-prefix () Int
 (ite (not index-ok) 1
 (ite (not family-ok) 18
 (ite (not tag-ok) 291
 (ite (= shape 0) 291
 (ite (= shape 1) 74565 74566))))))
(define-fun src-match () Bool
 (and index-ok family-ok tag-ok (or (not (= shape 1)) nested-ok)
      (or (not (= shape 2)) loan-ok)))
(define-fun src-guard-trace () Int
 (ite (and src-match (not (= guard 0))) (+ (* src-prefix 16) 7) src-prefix))
(define-fun src-live () Bool (and src-match (= shape 2) (= src-result 1)))
(define-fun src-trace () Int
 (ite (= src-result 1) (+ (* src-guard-trace 16) 9)
 (ite (and src-match (= shape 2) (not (= src-result 1)))
      (+ (* src-guard-trace 16) 8) src-guard-trace)))
; Independent candidate MIR CFG with guarded blocks and trace threading.
(define-fun append ((t Int) (e Int) (enabled Bool)) Int (ite enabled (+ (* t 16) e) t))
(define-fun b-family () Bool index-ok)
(define-fun b-tag () Bool (and b-family family-ok))
(define-fun b-payload () Bool (and b-tag tag-ok (not (= shape 0))))
(define-fun b-nested () Bool (and b-payload (= shape 1)))
(define-fun b-loan () Bool (and b-payload (= shape 2)))
(define-fun b-ready () Bool (and b-tag tag-ok (=> b-nested nested-ok) (=> b-loan loan-ok)))
(define-fun b-guard () Bool (and b-ready (not (= guard 0))))
(define-fun b-select () Bool (and b-ready (or (= guard 0) (= guard 2))))
(define-fun b-release () Bool (and b-loan loan-ok (not b-select)))
(define-fun mir-result () Int
 (ite b-select 1 (ite (not b-family) 2
 (ite (and b-loan (not loan-ok)) 3 (ite (and b-guard (= guard 3)) 4 0)))))
(define-fun t1 () Int (append 1 2 b-family))
(define-fun t2 () Int (append t1 3 b-tag))
(define-fun t3 () Int (append t2 4 b-payload))
(define-fun t4 () Int (append t3 5 b-nested))
(define-fun t5 () Int (append t4 6 b-loan))
(define-fun t6 () Int (append t5 7 b-guard))
(define-fun t7 () Int (append t6 8 b-release))
(define-fun mir-trace () Int (append t7 9 b-select))
(define-fun mir-live () Bool (and b-loan loan-ok (not b-release)))
; Universal equivalence over all abstract input combinations.
(push)(assert (not (= src-result mir-result)))(check-sat)(pop)
(push)(assert (not (= src-trace mir-trace)))(check-sat)(pop)
(push)(assert (not (= src-live mir-live)))(check-sat)(pop)
; No access before successful family/tag tests, no payload projection for discard.
(push)(assert (and b-payload (or (not index-ok) (not family-ok) (not tag-ok) (= shape 0))))(check-sat)(pop)
; No loan acquire for a discard or nested predicate.
(push)(assert (and b-loan (not (= shape 2))))(check-sat)(pop)
; No binder loan survives a non-selected arm; failure never leaks it.
(push)(assert (and mir-live (not (= mir-result 1))))(check-sat)(pop)
; A release is justified by exactly one successful acquire, not a failed acquire.
(push)(assert (and b-release (or (not b-loan) (not loan-ok))))(check-sat)(pop)
; No guard on an unsuccessful pattern or failed binding.
(push)(assert (and b-guard (not src-match)))(check-sat)(pop)
; A binder selected for the body remains live; later body cleanup is out of scope.
(push)(assert (and (= shape 2) b-select (not mir-live)))(check-sat)(pop)
; Mutation witnesses: compare actual weakened outcomes/traces with the source.
; Mutant omits family test in payload access.
(push)(assert (and index-ok (not family-ok) tag-ok (not (= shape 0)) (not b-payload)))(check-sat)(pop)
; Mutant projects discard.
(push)(assert (and b-tag tag-ok (= shape 0) (not b-payload)))(check-sat)(pop)
; Mutant omits rollback on guard failure.
(push)(assert (and b-loan loan-ok (= guard 1) (not src-live)))(check-sat)(pop)
; Mutant treats index error as nonmatch.
(push)(assert (and (not index-ok) (not (= src-result 0))))(check-sat)(pop)
; Mutant guard bypasses nested failure.
(push)(assert (and b-nested (not nested-ok) (= guard 2) (not b-select)))(check-sat)(pop)
; Mutant releases even after failed acquire.
(push)(assert (and b-loan (not loan-ok) (not b-release)))(check-sat)(pop)

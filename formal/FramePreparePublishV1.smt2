; Parametric serialized initialized-frame admission and child-only rollback.
; Integers model mathematical accounting, not concrete JVM allocator failure.
(set-logic QF_LIA)
(declare-const maxFrames Int)
(declare-const maxBytes Int)
(declare-const depth Int)
(declare-const bytes Int)
(declare-const size Int)
(declare-const prefix Int)
(declare-const validAuthority Bool)
(declare-const suspended Bool)
(declare-const op Int)
; op: 0 prepare failure, 1 successful publish, 2 publish then metadata rollback,
; 3 invalid prefix rejection. The transaction excludes concurrent observers.
(assert (and (> maxFrames 0) (> maxBytes 0) (<= 1 depth maxFrames) (<= depth bytes maxBytes)))
(define-fun admissible () Bool
 (and validAuthority (not suspended) (< depth maxFrames) (> size 0) (<= 0 prefix size) (<= size (- maxBytes bytes))))
(define-fun enabled () Bool
 (or (and (<= 0 op 2) admissible) (and (= op 3) (or (<= size 0) (< prefix 0) (> prefix size)))))
(define-fun dn () Int (+ depth (ite (= op 1) 1 0)))
(define-fun bn () Int (+ bytes (ite (= op 1) size 0)))
; 1 capacity and charge invariant
(push) (assert enabled) (assert (not (and (<= 1 dn maxFrames) (<= dn bn maxBytes)))) (check-sat) (pop)
; 2 preparation failure is neutral
(push) (assert enabled) (assert (= op 0)) (assert (or (not (= dn depth)) (not (= bn bytes)))) (check-sat) (pop)
; 3 invalid prefix rejection is neutral
(push) (assert enabled) (assert (= op 3)) (assert (or (not (= dn depth)) (not (= bn bytes)))) (check-sat) (pop)
; 4 successful publication charges exactly one frame and its byte length
(push) (assert enabled) (assert (= op 1)) (assert (or (not (= dn (+ depth 1))) (not (= bn (+ bytes size))))) (check-sat) (pop)
; 5 intermediate child publication is within quota even if metadata fails
(push) (assert enabled) (assert (= op 2)) (assert (or (> (+ depth 1) maxFrames) (> (+ bytes size) maxBytes))) (check-sat) (pop)
; 6 child-only rollback restores prior root accounting
(push) (assert enabled) (assert (= op 2)) (assert (or (not (= (- (+ depth 1) 1) dn)) (not (= (- (+ bytes size) size) bn)) (< dn 1))) (check-sat) (pop)
; 7 foreign or suspended execution cannot publish
(push) (assert enabled) (assert (= op 1)) (assert (or (not validAuthority) suspended)) (check-sat) (pop)
; 8 subtractive quota check prevents signed 32-bit overflow when quota is representable
(push) (assert enabled) (assert (= op 1)) (assert (<= maxBytes 2147483647)) (assert (> (+ bytes size) 2147483647)) (check-sat) (pop)
; 9 mutant early charge on preparation failure
(push) (assert enabled) (assert (= op 0)) (assert (not (= (+ bytes size) bytes))) (check-sat) (pop)
; 10 mutant whole-chain cancellation loses root
(push) (assert enabled) (assert (= op 2)) (assert (not (= 0 depth))) (check-sat) (pop)
; 11 mutant missing subtractive byte guard
(push) (assert validAuthority) (assert (not suspended)) (assert (< depth maxFrames)) (assert (> size 0)) (assert (> (+ bytes size) maxBytes)) (check-sat) (pop)

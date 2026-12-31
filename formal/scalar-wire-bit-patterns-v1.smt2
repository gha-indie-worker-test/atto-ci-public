; Abstract binary64 bit-pattern and little-endian serialization model.
; This is not a proof of native FFI, floating-point operations, or a compiler.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(define-fun is_nan ((v (_ BitVec 64))) Bool
  (and (= ((_ extract 62 52) v) #b11111111111)
       (distinct ((_ extract 51 0) v) #x0000000000000)))
(define-fun norm ((v (_ BitVec 64))) (_ BitVec 64)
  (ite (is_nan v) #x7ff8000000000000 v))
; Represent the byte stream as a bit vector with the first wire byte at the top.
(define-fun reverse_bytes ((v (_ BitVec 64))) (_ BitVec 64)
  (concat ((_ extract 7 0) v) ((_ extract 15 8) v)
          ((_ extract 23 16) v) ((_ extract 31 24) v)
          ((_ extract 39 32) v) ((_ extract 47 40) v)
          ((_ extract 55 48) v) ((_ extract 63 56) v)))
(define-fun wire ((v (_ BitVec 64))) (_ BitVec 64) (reverse_bytes (norm v)))
(define-fun admit ((b (_ BitVec 64))) Bool
  (= (wire (reverse_bytes b)) b))
; 1 Every byte-order permutation is reversible.
(push) (assert (distinct (reverse_bytes (reverse_bytes x)) x)) (check-sat) (pop)
; 2 Non-NaNs, including signed zero and infinities, retain their exact bits.
(push) (assert (not (is_nan x))) (assert (distinct (norm x) x)) (check-sat) (pop)
; 3 Every NaN maps to the one selected canonical bit pattern.
(push) (assert (is_nan x)) (assert (distinct (norm x) #x7ff8000000000000)) (check-sat) (pop)
; 4 Normalization is idempotent.
(push) (assert (distinct (norm (norm x)) (norm x))) (check-sat) (pop)
; 5 Canonical output is admitted by strict decode.
(push) (assert (not (admit (wire x)))) (check-sat) (pop)
; 6 Wire decode recovers the normalized bits.
(push) (assert (distinct (reverse_bytes (wire x)) (norm x))) (check-sat) (pop)
; 7 Strict admission agrees with canonicality of the decoded raw value.
(push) (assert (distinct (admit x) (= (norm (reverse_bytes x)) (reverse_bytes x)))) (check-sat) (pop)
; 8 The selected byte ordering has this asymmetric known-answer vector.
(push) (assert (distinct (reverse_bytes #x0123456789abcdef) #xefcdab8967452301)) (check-sat) (pop)
; 9 Signed zeros must remain distinguishable.
(push) (assert (= (wire #x0000000000000000) (wire #x8000000000000000))) (check-sat) (pop)
; 10 Infinity is preserved independently of the classifier definition.
(push) (assert (or (distinct (norm #x7ff0000000000000) #x7ff0000000000000)
                   (distinct (norm #xfff0000000000000) #xfff0000000000000))) (check-sat) (pop)
; 11-12 Nonvacuity controls: a changed NaN and an unchanged non-NaN exist.
(push) (assert (is_nan x)) (assert (distinct (norm x) x)) (check-sat) (pop)
(push) (assert (not (is_nan x))) (assert (= (norm x) x)) (check-sat) (pop)

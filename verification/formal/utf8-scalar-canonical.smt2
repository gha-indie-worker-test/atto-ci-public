; Abstract RFC 3629 scalar encoding, not a proof of a library decoder.
; Bytes are integers; length identifies the used prefix, unused bytes are zero.
(set-logic QF_LIA)
(define-fun trail ((b Int)) Bool (and (<= 128 b) (<= b 191)))
(define-fun valid ((n Int) (a Int) (b Int) (c Int) (d Int)) Bool
 (or (and (= n 1) (<= 0 a) (<= a 127) (= b 0) (= c 0) (= d 0))
     (and (= n 2) (<= 194 a) (<= a 223) (trail b) (= c 0) (= d 0))
     (and (= n 3) (<= 224 a) (<= a 239) (trail b) (trail c) (= d 0)
          (=> (= a 224) (>= b 160)) (=> (= a 237) (<= b 159)))
     (and (= n 4) (<= 240 a) (<= a 244) (trail b) (trail c) (trail d)
          (=> (= a 240) (>= b 144)) (=> (= a 244) (<= b 143)))))
(define-fun decode ((n Int) (a Int) (b Int) (c Int) (d Int)) Int
 (ite (= n 1) a
  (ite (= n 2) (+ (* 64 (- a 192)) (- b 128))
   (ite (= n 3) (+ (* 4096 (- a 224)) (* 64 (- b 128)) (- c 128))
    (+ (* 262144 (- a 240)) (* 4096 (- b 128)) (* 64 (- c 128)) (- d 128))))))
(declare-const n Int)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const d Int)
(declare-const m Int)
(declare-const e Int)
(declare-const f Int)
(declare-const g Int)
(declare-const h Int)
(define-fun x () Int (decode n a b c d))
(define-fun y () Int (decode m e f g h))
(assert (valid n a b c d))
; No out-of-range or surrogate scalar.
(push) (assert (or (< x 0) (> x 1114111))) (check-sat) (pop)
(push) (assert (and (>= x 55296) (<= x 57343))) (check-sat) (pop)
; No overlong encoding or length overlap.
(push) (assert (or (and (= n 2) (< x 128)) (and (= n 3) (< x 2048)) (and (= n 4) (< x 65536)))) (check-sat) (pop)
(push) (assert (or (and (= n 1) (> x 127)) (and (= n 2) (> x 2047)) (and (= n 3) (> x 65535)))) (check-sat) (pop)
; Distinct valid byte sequences cannot decode to the same scalar.
(push) (assert (valid m e f g h)) (assert (= x y))
 (assert (or (distinct n m) (distinct a e) (distinct b f) (distinct c g) (distinct d h))) (check-sat) (pop)
; Satisfiable controls for all encoding widths and U+10FFFF.
(push) (assert (= x 127)) (check-sat) (pop)
(push) (assert (= x 128)) (check-sat) (pop)
(push) (assert (= x 2048)) (check-sat) (pop)
(push) (assert (= x 65536)) (check-sat) (pop)
(push) (assert (= x 1114111)) (check-sat) (pop)

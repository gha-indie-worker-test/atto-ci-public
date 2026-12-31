; Candidate full-digest shard projection, one byte per iteration.
; Mathematical integer induction step; no guest or authority proof.
(set-logic QF_NIA)
(set-option :timeout 10000)
(declare-const n Int)(declare-const r Int)(declare-const b Int)
(declare-const k Int)(declare-const q Int)(declare-const t Int)
(assert (and (<= 1 n) (<= n 2147483647) (<= 0 r) (< r n) (<= 0 b) (<= b 255)))
(define-fun x () Int (+ (* 256 r) b))
; Intermediate is exact in signed i64 and JavaScript's integer range.
(push)(assert (or (< x 0) (>= x 549755813888)))(check-sat)(pop)
; Assume the Euclidean reduction contract x = q*n + t with 0 <= t < n.
(assert (and (<= 0 q) (<= 0 t) (< t n) (= x (+ (* q n) t))))
; Induction: old prefix = k*n+r; appended prefix has quotient 256*k+q.
(push)(assert (distinct (+ (* 256 (+ (* k n) r)) b) (+ (* (+ (* 256 k) q) n) t)))(check-sat)(pop)
; Uniqueness of a valid residual for the same reduced intermediate.
(declare-const other Int)(declare-const oq Int)
(push)(assert (and (<= 0 other) (< other n) (= x (+ (* oq n) other)) (distinct t other)))(check-sat)(pop)
; Negative control: omitting unsigned-byte interpretation changes a remainder.
(push)(assert (and (= n 7) (= r 0) (= b 255) (= t 3) (distinct t (mod (- b 256) n))))(check-sat)(pop)
; Negative control: dropping the next octet can lose its residue.
(push)(assert (and (= n 7) (= r 0) (= b 1) (= t 1) (distinct t (mod (* 256 r) n))))(check-sat)(pop)

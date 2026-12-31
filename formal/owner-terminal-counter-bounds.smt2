; Exact integer arithmetic with unsigned 64-bit representability bounds.
; No modular arithmetic, concurrency, runtime refinement or liveness claim.
(set-logic QF_LIA)
(define-fun M () Int 18446744073709551615)
(declare-const A Int)
(declare-const Q Int)
(declare-const R Int)
(declare-const S Int)
(declare-const F Int)
(declare-const B Int)
(declare-const C Int)
(declare-const sealed Bool)
(define-fun u64 ((v Int)) Bool (and (<= 0 v) (<= v M)))
(define-fun inv ((a Int)(q Int)(r Int)(s Int)(f Int)(b Int)) Bool
 (and (u64 a) (u64 q) (u64 r) (u64 s) (u64 f) (u64 b)
      (<= r 1) (<= (+ q r) C) (= a (+ q r s f b))))
(assert (<= 1 C))(assert (<= C 65536))
; Initialization and guarded transition preservation.
(push)(assert (not (inv 0 0 0 0 0 0)))(check-sat)(pop)
(assert (inv A Q R S F B))
(push)(assert (not sealed))(assert (< A M))(assert (< (+ Q R) C))
(assert (not (inv (+ A 1) (+ Q 1) R S F B)))(check-sat)(pop)
(push)(assert (not sealed))(assert (> Q 0))(assert (= R 0))
(assert (not (inv A (- Q 1) 1 S F B)))(check-sat)(pop)
(push)(assert (= R 1))(assert (not (inv A Q 0 (+ S 1) F B)))(check-sat)(pop)
(push)(assert (= R 1))(assert (not (inv A Q 0 S (+ F 1) B)))(check-sat)(pop)
(push)(assert sealed)(assert (> Q 0))(assert (not (inv A (- Q 1) R S F (+ B 1))))(check-sat)(pop)
; Terminal receipt arithmetic is representable, including processed and both partitions.
(push)(assert sealed)(assert (= Q 0))(assert (= R 0))
(assert (not (and (u64 (+ S F)) (= A (+ S F B)) (= B (- A (+ S F))))))(check-sat)(pop)
; Live count is representable, and checked subtraction cannot underflow.
(push)(assert (not (u64 (+ Q R))))(check-sat)(pop)
(push)(assert (not (and (u64 (- A (+ S F))) (>= (- A (+ S F)) B))))(check-sat)(pop)
; Saturation refuses new admission; existing work can still complete safely.
(define-fun admit-enabled () Bool (and (not sealed) (< A M) (< (+ Q R) C)))
(push)(assert (= A M))(assert admit-enabled)(check-sat)(pop)
; Controls: unguarded accepted increment, missing queued guard, duplicated outcome,
; and modularly wrapped acceptance without matching exact conservation.
(push)(assert (not sealed))(assert (= A M))(assert (< (+ Q R) C))
(assert (not (inv (+ A 1) (+ Q 1) R S F B)))(check-sat)(pop)
(push)(assert (= Q 0))(assert (= R 0))(assert (not (inv A (- Q 1) 1 S F B)))(check-sat)(pop)
(push)(assert (= R 1))(assert (not (inv A Q 0 (+ S 2) F B)))(check-sat)(pop)
(push)(assert (= A M))(assert (< (+ Q R) C))
(assert (not (inv 0 (+ Q 1) R S F B)))(check-sat)(pop)

; Abstract concrete prefix and inverse index map, arbitrary positive capacity.
; The inverse is a ghost map, not required runtime storage. Serialized steps.
(set-logic QF_AUFLIA)
(declare-const N Int)
(declare-const k Int)
(declare-const i Int)
(declare-const j Int)
(declare-const v Int)
(declare-const s Int)
(declare-const A (Array Int Int))
(declare-const B (Array Int Int))
(define-fun rng ((x Int)) Bool (and (<= 0 x) (< x N)))
(define-fun bounds ((K Int)) Bool (and (<= 0 K) (<= K N)))
(define-fun forward ((I Int) (K Int) (AA (Array Int Int)) (BB (Array Int Int))) Bool
 (=> (and (<= 0 I) (< I K)) (and (rng (select AA I)) (= (select BB (select AA I)) I))))
(define-fun backward ((V Int) (K Int) (AA (Array Int Int)) (BB (Array Int Int))) Bool
 (=> (rng V) (or (= (select BB V) (- 1))
  (and (<= 0 (select BB V)) (< (select BB V) K) (= (select AA (select BB V)) V)))))
(assert (> N 0))
; Empty initialization: ghost map defaults to absent.
(push)(assert (= (select B v) (- 1)))
(assert (not (and (bounds 0) (forward i 0 A B) (backward v 0 A B))))(check-sat)(pop)
(assert (bounds k))(assert (rng s))
(assert (forward i k A B))(assert (forward j k A B))(assert (backward v k A B))
; Push: absent slot, nonfull prefix. Store at the next unused position.
(push)(assert (< k N))(assert (= (select B s) (- 1)))
(assert (not (bounds (+ k 1))))(check-sat)(pop)
(push)(assert (< k N))(assert (= (select B s) (- 1)))
(assert (not (forward i (+ k 1) (store A k s) (store B s k))))(check-sat)(pop)
(push)(assert (< k N))(assert (= (select B s) (- 1)))
(assert (not (backward v (+ k 1) (store A k s) (store B s k))))(check-sat)(pop)
; Pop: top slot must be present and its inverse points to the top.
; The physical suffix is ignored after shrinking the prefix.
(push)(assert (> k 0))(assert (= s (select A (- k 1))))(assert (= (select B s) (- k 1)))
(assert (not (bounds (- k 1))))(check-sat)(pop)
(push)(assert (> k 0))(assert (= s (select A (- k 1))))(assert (= (select B s) (- k 1)))
(assert (not (forward i (- k 1) A (store B s (- 1)))))(check-sat)(pop)
(push)(assert (> k 0))(assert (= s (select A (- k 1))))(assert (= (select B s) (- k 1)))
(assert (not (backward v (- k 1) A (store B s (- 1)))))(check-sat)(pop)
; Two occupied prefix entries cannot contain the same slot.
(push)(assert (<= 0 i))(assert (< i j))(assert (< j k))
(assert (= (select A i) (select A j)))(check-sat)(pop)
; Negative controls: omit inverse update on push/pop, push existing slot,
; and use an off-by-one destination on push.
(push)(assert (< k N))(assert (= (select B s) (- 1)))(assert (= i k))
(assert (not (forward i (+ k 1) (store A k s) B)))(check-sat)(pop)
(push)(assert (> k 0))(assert (= s (select A (- k 1))))(assert (= (select B s) (- k 1)))(assert (= v s))
(assert (not (backward v (- k 1) A B)))(check-sat)(pop)
(push)(assert (< k N))(assert (<= 0 i))(assert (< i k))(assert (= s (select A i)))
(assert (not (forward i (+ k 1) (store A k s) (store B s k))))(check-sat)(pop)
(push)(assert (< k N))(assert (= (select B s) (- 1)))(assert (= i k))
(assert (not (forward i (+ k 1) (store A (+ k 1) s) (store B s k))))(check-sat)(pop)

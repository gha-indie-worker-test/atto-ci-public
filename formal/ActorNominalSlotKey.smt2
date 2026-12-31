; Abstract authenticated identity + scalar signature slot key, not an ABI.
; Package handles are trusted inputs, not source-controlled spellings.
(set-logic QF_BV)
(declare-const p (_ BitVec 8))
(declare-const q (_ BitVec 8))
(declare-const n (_ BitVec 8))
(declare-const m (_ BitVec 8))
(declare-const a (_ BitVec 8))
(declare-const b (_ BitVec 8))
(declare-const f (_ BitVec 8))
(declare-const g (_ BitVec 8))
(declare-const x (_ BitVec 6))
(declare-const y (_ BitVec 6))
(define-fun key ((P (_ BitVec 8)) (N (_ BitVec 8)) (A (_ BitVec 8)) (F (_ BitVec 8)) (X (_ BitVec 6))) (_ BitVec 38)
  (concat P (concat N (concat A (concat F X)))))
(define-fun same () Bool (and (= p q) (= n m) (= a b) (= f g) (= x y)))
(define-fun sameKey () Bool (= (key p n a f x) (key q m b g y)))
; Exact tuple/key equivalence for every valuation of finite fields.
(push) (assert (distinct same sameKey)) (check-sat) (pop)
; Same short actor/method spelling cannot collapse a foreign package.
(push) (assert sameKey) (assert (distinct p q)) (check-sat) (pop)
; Same package cannot collapse a foreign namespace.
(push) (assert sameKey) (assert (distinct n m)) (check-sat) (pop)
; Same namespace cannot collapse different actors or overload slots.
(push) (assert sameKey) (assert (or (distinct a b) (distinct f g) (distinct x y))) (check-sat) (pop)
; Positive exact identity (including zero arity).
(push) (assert sameKey) (assert (= x (_ bv0 6))) (check-sat) (pop)
; Countermodel: dropping trusted package identity.
(push) (assert (= n m)) (assert (= a b)) (assert (= f g)) (assert (= x y)) (assert (distinct p q)) (assert (not sameKey)) (check-sat) (pop)
; Countermodel: dropping namespace identity.
(push) (assert (= p q)) (assert (= a b)) (assert (= f g)) (assert (= x y)) (assert (distinct n m)) (assert (not sameKey)) (check-sat) (pop)
; Countermodel: dropping actor identity.
(push) (assert (= p q)) (assert (= n m)) (assert (= f g)) (assert (= x y)) (assert (distinct a b)) (assert (not sameKey)) (check-sat) (pop)
; Countermodel: dropping method identity.
(push) (assert (= p q)) (assert (= n m)) (assert (= a b)) (assert (= x y)) (assert (distinct f g)) (assert (not sameKey)) (check-sat) (pop)
; Countermodel: dropping arity.
(push) (assert (= p q)) (assert (= n m)) (assert (= a b)) (assert (= f g)) (assert (distinct x y)) (assert (not sameKey)) (check-sat) (pop)

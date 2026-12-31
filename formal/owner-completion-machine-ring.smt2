; 32-bit unsigned ring cursors for capacities 1..65536; 64-bit generations.
; Arithmetic refinement only, not a memory-order or implementation proof.
(set-logic QF_BV)
(declare-const N (_ BitVec 32))
(declare-const h (_ BitVec 32))
(declare-const t (_ BitVec 32))
(declare-const q (_ BitVec 32))
(define-fun one () (_ BitVec 32) #x00000001)
(define-fun zero () (_ BitVec 32) #x00000000)
(define-fun pos ((H (_ BitVec 32)) (K (_ BitVec 32))) (_ BitVec 32)
  (ite (bvult (bvadd H K) N) (bvadd H K) (bvsub (bvadd H K) N)))
(define-fun adv ((I (_ BitVec 32))) (_ BitVec 32)
  (ite (= (bvadd I one) N) zero (bvadd I one)))
(define-fun inv ((H (_ BitVec 32)) (T (_ BitVec 32)) (Q (_ BitVec 32))) Bool
  (and (bvugt N zero) (bvule N #x00010000) (bvult H N) (bvult T N)
       (bvule Q N) (= T (pos H Q))))
(assert (inv h t q))
; 1: cursor plus queue count cannot overflow, using a widened exact sum.
(push)(assert (not (= ((_ zero_extend 1) (bvadd h q))
  (bvadd ((_ zero_extend 1) h) ((_ zero_extend 1) q)))))(check-sat)(pop)
; 2-3: enqueue and dequeue preserve machine ring invariant.
(push)(assert (bvult q N))(assert (not (inv h (adv t) (bvadd q one))))(check-sat)(pop)
(push)(assert (bvugt q zero))(assert (not (inv (adv h) t (bvsub q one))))(check-sat)(pop)
; 4: enqueue count cannot wrap.
(push)(assert (bvult q N))(assert (bvule (bvadd q one) q))(check-sat)(pop)
; 5: dequeue count cannot underflow.
(push)(assert (bvugt q zero))(assert (bvuge (bvsub q one) q))(check-sat)(pop)
; 6-7: checked advance stays in range without overflowing.
(push)(assert (bvuge (adv h) N))(check-sat)(pop)
(push)(assert (not (= ((_ zero_extend 1) (bvadd t one))
  (bvadd ((_ zero_extend 1) t) ((_ zero_extend 1) one)))))(check-sat)(pop)
; 8: 64-bit nonwrapping issuance is strictly increasing and nonzero.
(declare-const g (_ BitVec 64))
(define-fun next () (_ BitVec 64) (bvadd g #x0000000000000001))
(push)(assert (not (= g #xffffffffffffffff)))
(assert (or (bvule next g) (= next #x0000000000000000)))(check-sat)(pop)
; Negative controls: full enqueue, empty dequeue, missing wrap, unchecked generation.
(push)(assert (= q N))(assert (not (inv h (adv t) (bvadd q one))))(check-sat)(pop)
(push)(assert (= q zero))(assert (not (inv (adv h) t (bvsub q one))))(check-sat)(pop)
(push)(assert (bvult q N))(assert (= (bvadd t one) N))
(assert (not (inv h (bvadd t one) (bvadd q one))))(check-sat)(pop)
(push)(assert (= g #xffffffffffffffff))(assert (= next #x0000000000000000))(check-sat)(pop)

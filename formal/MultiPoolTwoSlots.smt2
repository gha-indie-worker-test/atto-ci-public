; Per-pool arithmetic of two receipt slots, serialized operations.
; Authentic receipt selection and atomic cross-pool transition assumed.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const x (_ BitVec 64))
(declare-const y (_ BitVec 64))
(declare-const amount (_ BitVec 64))
(declare-const liveX Bool)
(declare-const liveY Bool)
(declare-const op (_ BitVec 2))
(define-fun z () (_ BitVec 64) (_ bv0 64))
(define-fun wide ((n (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) n))
(define-fun inv ((u (_ BitVec 64)) (a (_ BitVec 64)) (b (_ BitVec 64)) (la Bool) (lb Bool)) Bool
 (and (bvule u cap) (= (wide u) (bvadd (wide a) (wide b))) (=> (not la) (= a z)) (=> (not lb) (= b z))))
(assert (inv used x y liveX liveY))
(define-fun reserveX () Bool (and (= op #b00) (not liveX) (bvule amount (bvsub cap used))))
(define-fun reserveY () Bool (and (= op #b01) (not liveY) (bvule amount (bvsub cap used))))
(define-fun refundX () Bool (and (= op #b10) liveX))
(define-fun refundY () Bool (and (= op #b11) liveY))
(define-fun nx () (_ BitVec 64) (ite reserveX amount (ite refundX z x)))
(define-fun ny () (_ BitVec 64) (ite reserveY amount (ite refundY z y)))
(define-fun nu () (_ BitVec 64) (ite (or reserveX reserveY) (bvadd used amount) (ite refundX (bvsub used x) (ite refundY (bvsub used y) used))))
(define-fun lx () Bool (or reserveX (and liveX (not refundX))))
(define-fun ly () Bool (or reserveY (and liveY (not refundY))))
; Inductive conservation and cap.
(push)(assert (not (inv nu nx ny lx ly)))(check-sat)(pop)
; Refund only removes the selected charge; peer remains unchanged.
(push)(assert refundX)(assert (or (distinct ny y) (distinct ly liveY) (distinct nu y)))(check-sat)(pop)
(push)(assert refundY)(assert (or (distinct nx x) (distinct lx liveX) (distinct nu x)))(check-sat)(pop)
; Rejected operation is stutter.
(push)(assert (not (or reserveX reserveY refundX refundY)))(assert (or (distinct nu used) (distinct nx x) (distinct ny y) (distinct lx liveX) (distinct ly liveY)))(check-sat)(pop)
; Both occupied blocks even zero-byte reserve.
(push)(assert liveX)(assert liveY)(assert (= amount z))(assert (or reserveX reserveY))(check-sat)(pop)
; Mutant ignores existing occupancy charge during admission.
(push)(assert (not liveY))(assert (= op #b01))(assert (bvule amount cap))(assert (not reserveY))(check-sat)(pop)
; Mutant subtracts other slot on refund.
(push)(assert refundX)(assert (distinct (bvsub used y) y))(check-sat)(pop)
; Positive control: zero-charge occupied slot alongside nonzero full-cap peer.
(push)(assert reserveY)(assert liveX)(assert (= used cap))(assert (distinct x z))(assert (= amount z))(assert lx)(assert ly)(check-sat)(pop)

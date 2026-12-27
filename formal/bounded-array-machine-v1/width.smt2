; Actual fixed-width arithmetic reference for the 31-cell bounded profile.
; 32-bit unsigned metadata; signed i64 index, no narrowing before admission.
(set-logic QF_BV)
(declare-const cap (_ BitVec 32))
(declare-const len (_ BitVec 32))
(declare-const used (_ BitVec 32))
(declare-const base (_ BitVec 32))
(declare-const budget (_ BitVec 32))
(declare-const idx (_ BitVec 64))
(assert (or (= cap #x00000001) (= cap #x00000002) (= cap #x00000004) (= cap #x00000008) (= cap #x00000010)))
(assert (bvule len cap))
(assert (bvule base #x0000001f))
(assert (bvule cap used))
(assert (bvule (bvadd base cap) used))
(assert (bvule used #x0000001f))
(assert (bvule #x00000008 budget))
(assert (bvule budget #x000000f8))
(assert (bvule (bvshl used #x00000003) budget))
(define-fun full () Bool (= len cap))
(define-fun next () (_ BitVec 32) (bvshl cap #x00000001))
(define-fun charge () (_ BitVec 32) (bvadd used next))
(define-fun grow () Bool (and full (bvult cap #x00000010) (bvule charge #x0000001f) (bvule (bvshl charge #x00000003) budget)))
(define-fun admit () Bool (or (not full) grow))
(define-fun newbase () (_ BitVec 32) (ite grow used base))
(define-fun newcap () (_ BitVec 32) (ite grow next cap))
(define-fun newused () (_ BitVec 32) (ite grow charge used))
(define-fun newlen () (_ BitVec 32) (ite admit (bvadd len #x00000001) len))
(define-fun validindex () Bool (and (bvsge idx #x0000000000000000) (bvult idx ((_ zero_extend 32) len))))
(define-fun narrow () (_ BitVec 32) ((_ extract 31 0) idx))
; Inductive metadata, bounded all arithmetic.
(push)(assert (or (bvugt newlen newcap) (bvugt (bvadd newbase newcap) newused) (bvugt newused #x0000001f) (bvugt (bvshl newused #x00000003) budget)))(check-sat)(pop)
; Doubling and charge cannot wrap or exceed 31 cells if admitted.
(push)(assert grow)(assert (or (bvule next cap) (bvule charge used) (bvugt charge #x0000001f)))(check-sat)(pop)
; Address of appended 8-byte element fits bounded physical cell backing.
(push)(assert admit)(assert (bvugt (bvadd (bvshl (bvadd newbase len) #x00000003) #x00000008) #x000000f8))(check-sat)(pop)
; Valid signed index narrows exactly.
(push)(assert validindex)(assert (distinct ((_ zero_extend 32) narrow) idx))(check-sat)(pop)
; Valid index offset ends within charged backing.
(push)(assert validindex)(assert (bvugt (bvadd (bvshl (bvadd base narrow) #x00000003) #x00000008) (bvshl used #x00000003)))(check-sat)(pop)
; Denied operation metadata unchanged.
(push)(assert (not admit))(assert (or (distinct newbase base) (distinct newcap cap) (distinct newused used) (distinct newlen len)))(check-sat)(pop)
; Growth ranges disjoint.
(push)(assert grow)(assert (bvult newbase (bvadd base cap)))(check-sat)(pop)
; Nonvacuity: append and grow and valid get.
(push)(assert (not full))(assert admit)(check-sat)(pop)
(push)(assert grow)(check-sat)(pop)
(push)(assert validindex)(check-sat)(pop)
; Counterexample to truncating before bounds, signed-negative unsigned truncation, refund-old.
(push)(assert (not validindex))(assert (bvult narrow len))(assert (bvsge idx #x0000000000000000))(check-sat)(pop)
(push)(assert (bvslt idx #x0000000000000000))(assert (bvult narrow len))(check-sat)(pop)
(push)(assert full)(assert (bvult cap #x00000010))(assert (not grow))(assert (bvule (bvshl (bvadd used cap) #x00000003) budget))(check-sat)(pop)

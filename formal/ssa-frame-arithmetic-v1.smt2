(set-logic QF_BV)
; Checked u32 alignment for candidate spill frame. Wide arithmetic is the oracle.
(declare-const x (_ BitVec 32))
(declare-const a (_ BitVec 32))
(define-fun w ((v (_ BitVec 32))) (_ BitVec 33) ((_ zero_extend 1) v))
(define-fun pad () (_ BitVec 32) (ite (= (bvurem x a) #x00000000) #x00000000 (bvsub a (bvurem x a))))
(define-fun wide () (_ BitVec 33) (bvadd (w x) (w pad)))
(define-fun rounded () (_ BitVec 32) ((_ extract 31 0) wide))
(define-fun safe () Bool (bvule wide #b011111111111111111111111111111111))
(assert (or (= a #x00000001) (= a #x00000008) (= a #x00000010)))
; Padding is strictly less than alignment.
(push)(assert (bvuge pad a))(check-sat)(pop)
; Checked round up is aligned and monotone.
(push)(assert safe)(assert (not (= (bvurem rounded a) #x00000000)))(check-sat)(pop)
(push)(assert safe)(assert (bvult rounded x))(check-sat)(pop)
; No smaller aligned value lies in [x,rounded).
(declare-const y (_ BitVec 32))
(push)(assert safe)(assert (bvuge y x))(assert (bvult y rounded))(assert (= (bvurem y a) #x00000000))(check-sat)(pop)
; A following positive-width interval starting at rounded cannot overlap a previous range ending at x.
(declare-const start (_ BitVec 32))
(declare-const width (_ BitVec 32))
(define-fun end () (_ BitVec 33) (bvadd (w rounded) (w width)))
(assert (or (= width #x00000001) (= width #x00000008)))
(push)(assert safe)(assert (bvult start x))(assert (bvule end #b011111111111111111111111111111111))(assert (bvult rounded x))(assert (bvult (w start) end))(check-sat)(pop)
; A contained interval lies within capacity; no wrap permitted.
(declare-const cap (_ BitVec 32))
(declare-const frame (_ BitVec 32))
(push)(assert (bvule end (w frame)))(assert (bvule frame cap))(assert (bvugt end (w cap)))(check-sat)(pop)
; Negative controls: unchecked addition can wrap; arbitrary unaligned start can be wrong.
(push)(assert (= x #xffffffff))(assert (= a #x00000010))(assert (not safe))(assert (bvult rounded x))(check-sat)(pop)
(push)(assert (= x #x00000001))(assert (= a #x00000008))(assert (not (= (bvurem x a) #x00000000)))(check-sat)(pop)

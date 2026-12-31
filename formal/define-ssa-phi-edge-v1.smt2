; Bounded SSA phi admission: diamond and loop edges. No runtime values.
(set-logic QF_BV)
(declare-const p Bool) ; false = left predecessor, true = right
(declare-const q Bool)
(declare-const a (_ BitVec 2)) ; definition block: entry,left,right,join
(declare-const b (_ BitVec 2))
(declare-const ta (_ BitVec 2)) ; bool,int,float,invalid
(declare-const tb (_ BitVec 2))
(declare-const ty (_ BitVec 2))
(define-fun available ((d (_ BitVec 2)) (edge Bool)) Bool
 (or (= d #b00) (= d (ite edge #b10 #b01))))
(define-fun admit () Bool (and (distinct p q) (distinct ty #b11)
 (= ta ty) (= tb ty) (available a p) (available b q)))
; Canonical labeled oracle: reorder the two operands by predecessor.
(define-fun l () (_ BitVec 2) (ite p b a))
(define-fun r () (_ BitVec 2) (ite p a b))
(define-fun lt () (_ BitVec 2) (ite p tb ta))
(define-fun rt () (_ BitVec 2) (ite p ta tb))
(define-fun oracle () Bool (and (xor p q) (distinct ty #b11) (= lt ty) (= rt ty)
 (or (= l #b00) (= l #b01)) (or (= r #b00) (= r #b10))))
; Loop: entry=0, header=1, latch=2, exit=3. Phi definitions at header
; may be used on latch edge, but not on entry edge.
(declare-const pre (_ BitVec 2))
(declare-const latch (_ BitVec 2))
(define-fun loop_ok () Bool (and (= pre #b00) (distinct latch #b11)))
; 8 UNSAT obligations
(push)(assert (xor admit oracle))(check-sat)(pop)
(push)(assert (and admit (= p q)))(check-sat)(pop)
(push)(assert (and admit (or (distinct ta ty) (distinct tb ty))))(check-sat)(pop)
(push)(assert (and admit (or (= a #b11) (= b #b11))))(check-sat)(pop)
(push)(assert (and admit (or (= a (ite p #b01 #b10)) (= b (ite q #b01 #b10)))))(check-sat)(pop)
(push)(assert (and loop_ok (distinct pre #b00)))(check-sat)(pop)
(push)(assert (and loop_ok (= latch #b11)))(check-sat)(pop)
(push)(assert (and (= pre #b01) loop_ok))(check-sat)(pop)
; 5 SAT controls: valid diamond, loop-carried self, missing coverage, sibling operand, wrong kind
(push)(assert admit)(assert (= l #b01))(assert (= r #b10))(check-sat)(pop)
(push)(assert loop_ok)(assert (= latch #b01))(check-sat)(pop)
(push)(assert (and (= p q) (= ta ty) (= tb ty) (distinct ty #b11) (available a p) (available b q) (not admit)))(check-sat)(pop)
(push)(assert (and (distinct p q) (= a (ite p #b01 #b10)) (= ta ty) (= tb ty) (distinct ty #b11) (available b q) (not admit)))(check-sat)(pop)
(push)(assert (and (distinct p q) (available a p) (available b q) (distinct ta ty) (distinct ty #b11) (= tb ty) (not admit)))(check-sat)(pop)

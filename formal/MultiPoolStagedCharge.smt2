; Abstract single-event-loop ledger after input staging. Nested work may change used.
; Both before and after staging obey cap; no callbacks during commit assumed.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const before (_ BitVec 64))
(declare-const after (_ BitVec 64))
(declare-const debit (_ BitVec 64))
(declare-const selected Bool)
(declare-const free Bool)
(define-fun wide ((x (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) x))
(assert (and (bvule before cap) (bvule after cap)))
(define-fun admit () Bool (and selected free (bvule debit (bvsub cap after))))
(define-fun result () (_ BitVec 64) (ite admit (bvadd after debit) after))
; 1 widened oracle equivalence after staging.
(push)(assert (xor admit (and selected free (bvule (bvadd (wide after) (wide debit)) (wide cap)))))(check-sat)(pop)
; 2 no wrap and cap preservation.
(push)(assert admit)(assert (or (bvugt result cap) (distinct (wide result) (bvadd (wide after) (wide debit)))))(check-sat)(pop)
; 3 rejected outer operation preserves post-staging state, not pre-staging state.
(push)(assert (not admit))(assert (distinct result after))(check-sat)(pop)
; 4 no slot or no selected pool prevents commit.
(push)(assert (or (not free) (not selected)))(assert admit)(check-sat)(pop)
; 5 pre-staging capacity test can become invalid after intervening allocation.
(push)(assert selected)(assert free)(assert (bvule debit (bvsub cap before)))(assert (bvugt (bvadd (wide after) (wide debit)) (wide cap)))(check-sat)(pop)
; 6 pre-staging rollback can erase an independently completed nested transition.
(push)(assert (not admit))(assert (distinct before after))(check-sat)(pop)
; 7 valid full-capacity zero-charge control.
(push)(assert (= after cap))(assert (= debit (_ bv0 64)))(assert admit)(check-sat)(pop)

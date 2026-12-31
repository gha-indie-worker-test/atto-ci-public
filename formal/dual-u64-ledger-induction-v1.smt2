; MODEL_ONLY: serialized selected ledger slot plus arbitrary other live debt.
; Full-width unsigned accounting, independent budgets, authenticated reclaim.
; No allocator, scheduler, actual free, or backend refinement claim.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const backing (_ BitVec 64))
(declare-const otherc (_ BitVec 64))
(declare-const otherp (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const p (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const held (_ BitVec 64))
(declare-const gen (_ BitVec 64))
(declare-const x (_ BitVec 64))
(declare-const y (_ BitVec 64))
(declare-const ticket (_ BitVec 64))
(declare-const local Bool)
(declare-const op (_ BitVec 2))
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun max64 () (_ BitVec 64) #xffffffffffffffff)
(define-fun wide ((a (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) a))
(define-fun inv ((a (_ BitVec 64)) (b (_ BitVec 64)) (u (_ BitVec 64)) (h (_ BitVec 64)) (g (_ BitVec 64))) Bool
 (and (bvule otherc otherp) (bvule a b) (= (= a zero) (= b zero))
      (distinct g zero) (=> (distinct a zero) (distinct g max64))
      (= (wide u) (bvadd (wide otherc) (wide a)))
      (= (wide h) (bvadd (wide otherp) (wide b)))
      (bvule u cap) (bvule h backing)))
(define-fun reserve-ok () Bool
 (and (= op #b00) (= c zero) (distinct gen max64) (distinct x zero) (bvule x y)
      (bvule x (bvsub cap used)) (bvule y (bvsub backing held))))
(define-fun refund-ok () Bool
 (and (= op #b01) (distinct c zero) local (= ticket gen)))
(define-fun nc () (_ BitVec 64) (ite reserve-ok x (ite refund-ok zero c)))
(define-fun np () (_ BitVec 64) (ite reserve-ok y (ite refund-ok zero p)))
(define-fun nu () (_ BitVec 64) (ite reserve-ok (bvadd used x) (ite refund-ok (bvsub used c) used)))
(define-fun nh () (_ BitVec 64) (ite reserve-ok (bvadd held y) (ite refund-ok (bvsub held p) held)))
(define-fun ng () (_ BitVec 64) (ite refund-ok (bvadd gen one) gen))
(define-fun same () Bool (and (= nc c) (= np p) (= nu used) (= nh held) (= ng gen)))
; 1. Empty selected slot with arbitrary well-formed other debt is a valid base.
(push)
(assert (and (bvule otherc otherp) (bvule otherc cap) (bvule otherp backing)))
(assert (not (inv zero zero otherc otherp one))) (check-sat) (pop)
(assert (inv c p used held gen))
; 2. Inductive preservation: no wrap or accounting discrepancy.
(push) (assert (not (inv nc np nu nh ng))) (check-sat) (pop)
; 3. Admission independently obeys both wide arithmetic limits.
(push) (assert (and reserve-ok (or (bvugt (bvadd (wide used) (wide x)) (wide cap))
                                  (bvugt (bvadd (wide held) (wide y)) (wide backing))))) (check-sat) (pop)
; 4. No zero or under-reserved admission.
(push) (assert (and reserve-ok (or (= x zero) (bvult y x)))) (check-sat) (pop)
; 5. Foreign/stale refunds preserve the whole selected slot and aggregates.
(push) (assert (and (= op #b01) (or (not local) (distinct ticket gen)) (not same))) (check-sat) (pop)
; 6. Refund subtracts exact paired debt; other debt conserved.
(push) (assert (and refund-ok (or (distinct nu otherc) (distinct nh otherp)
                                 (distinct nc zero) (distinct np zero)))) (check-sat) (pop)
; 7. A successful refund advances the generation strictly.
(push) (assert (and refund-ok (not (bvugt ng gen)))) (check-sat) (pop)
; 8. Exhausted slot cannot reenter service.
(push) (assert (and (= gen max64) (not same))) (check-sat) (pop)
; 9. Rejected operation is failure-atomic.
(push) (assert (and (not reserve-ok) (not refund-ok) (not same))) (check-sat) (pop)
; 10. Duplicate receipt cannot match the next live generation.
(push) (assert (and refund-ok (= ticket ng))) (check-sat) (pop)
; Nonvacuity witnesses under invariant.
(push) (assert (and reserve-ok (distinct x y))) (check-sat) (pop)
(push) (assert (and reserve-ok (= nu cap) (= nh backing))) (check-sat) (pop)
(push) (assert (and refund-ok (distinct otherp zero) (distinct c p))) (check-sat) (pop)
(push) (assert (and (= op #b00) (= c zero) (distinct gen max64) (distinct x zero) (bvule x y)
                    (bvule x (bvsub cap used)) (bvugt y (bvsub backing held)) same)) (check-sat) (pop)
(push) (assert (and (= op #b00) (= c zero) (distinct gen max64) (distinct x zero) (bvule x y)
                    (bvugt x (bvsub cap used)) (bvule y (bvsub backing held)) same)) (check-sat) (pop)
(push) (assert (and refund-ok (= gen (bvsub max64 one)) (= ng max64))) (check-sat) (pop)

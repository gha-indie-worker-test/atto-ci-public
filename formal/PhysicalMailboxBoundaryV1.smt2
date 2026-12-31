; Serialized host adapter boundary abstraction. Not a slab or concurrency proof.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const physical Int)
(declare-const loans Int)
(declare-const handle Bool)
(declare-const same-issuer Bool)
(declare-const same-generation Bool)
(declare-const exact-extent Bool)
(define-fun valid-id () Bool (and same-issuer same-generation exact-extent))
(declare-const open Bool)
(declare-const retiring Int)
(declare-const quarantine Bool)
(declare-const op Int)
(declare-const bytes Int)
(declare-const admit Bool)
(declare-const freed Bool)
(declare-const physical-after Int)
(declare-const loans-after Int)
(declare-const retiring-after Int)
(declare-const open-after Bool)
(assert (and (>= a 0) (>= b 0) (>= physical 0) (>= loans 0) (>= retiring 0)
             (>= physical-after 0) (>= loans-after 0) (>= retiring-after 0)))
(define-fun consistent ((x Int)(y Int)(p Int)(l Int)(h Bool)(o Bool)(r Int)(valid Bool)) Bool
 (and o (= l 0) (= r 0) (= p (+ x y)) (= h (> (+ x y) 0)) (=> h valid)))
(define-fun ready () Bool (and (not quarantine) (consistent a b physical loans handle open retiring valid-id)))
; 0 = allocate to a, 1 = transfer a->b, 2 = release, 3 = denied/no-op.
; admit abstracts prior logical receipt and capacity checks.
(define-fun alloc () Bool (and ready (= op 0) admit (= (+ a b) 0) (> bytes 0)))
(define-fun transfer () Bool (and ready (= op 1) admit (> a 0) (= b 0)))
(define-fun release () Bool (and ready (= op 2) admit (> (+ a b) 0)))
(define-fun settled () Bool (and freed open-after (= physical-after 0) (= loans-after 0) (= retiring-after 0)))
; Physical allocation success is assumed here to publish exactly bytes.
(define-fun an () Int (ite alloc bytes (ite transfer 0 (ite (and release settled) 0 a))))
(define-fun bn () Int (ite transfer a (ite (and release settled) 0 b)))
(define-fun pn () Int (ite alloc bytes (ite release physical-after physical)))
(define-fun ln () Int (ite release loans-after loans))
(define-fun rn () Int (ite release retiring-after retiring))
(define-fun on () Bool (ite release open-after open))
(define-fun hn () Bool (ite alloc true (ite (and release settled) false handle)))
(define-fun idn () Bool (ite alloc true valid-id))
(define-fun qn () Bool (or quarantine (not ready) (and release (not settled))))
; 1. Nonquarantined next boundary is consistent.
(push) (assert (not qn)) (assert (not (consistent an bn pn ln hn on rn idn))) (check-sat) (pop)
; 2. Quarantine is sticky.
(push) (assert quarantine) (assert (not qn)) (check-sat) (pop)
; 3. A failed gate cannot mutate logical charges or issue new allocation.
(push) (assert (not ready)) (assert (or (not (= an a)) (not (= bn b)) alloc transfer release)) (check-sat) (pop)
; 4. A logical transfer preserves total charge and backing bytes.
(push) (assert transfer) (assert (or (not (= (+ an bn) (+ a b))) (not (= pn physical)))) (check-sat) (pop)
; 5. Failed physical settlement cannot debit logical charge.
(push) (assert release) (assert (not settled)) (assert (or (not (= an a)) (not (= bn b)))) (check-sat) (pop)
; 6. A debit on release implies quiescence and zero physical payload.
(push) (assert release) (assert (< (+ an bn) (+ a b))) (assert (or (> pn 0) (> ln 0) (> rn 0) (not on) (not freed))) (check-sat) (pop)
; 7. Denial at a healthy boundary stutters.
(push) (assert ready) (assert (not admit)) (assert (or qn (not (= an a)) (not (= bn b)) (not (= pn physical)))) (check-sat) (pop)
; 8. Missing handle with nonzero logical debt forces quarantine.
(push) (assert (> (+ a b) 0)) (assert (not handle)) (assert (not qn)) (check-sat) (pop)
; 9-11. Domain, generation and extent contradictions cannot admit transfers.
(push) (assert handle) (assert (not same-issuer)) (assert transfer) (check-sat) (pop)
(push) (assert handle) (assert (not same-generation)) (assert transfer) (check-sat) (pop)
(push) (assert handle) (assert (not exact-extent)) (assert transfer) (check-sat) (pop)
; 12. Mutant: transfer with missing handle if physical gate is ignored.
(push) (assert (= op 1)) (assert admit) (assert (> a 0)) (assert (= b 0)) (assert (not handle)) (assert (not ready)) (check-sat) (pop)
; 10. Mutant: debit on destroy admission without verifying settlement.
(push) (assert release) (assert freed) (assert (> physical-after 0)) (assert (not settled)) (check-sat) (pop)
; 11. Nonvacuity: healthy release can clear charge and handle.
(push) (assert release) (assert settled) (assert (= (+ an bn) 0)) (assert (not qn)) (check-sat) (pop)
; Mutants: presence-only validation admits an invalid backing handle.
(push) (assert (= op 1)) (assert admit) (assert (> a 0)) (assert (= b 0)) (assert (consistent a b physical loans handle open retiring true)) (assert (not same-issuer)) (check-sat) (pop)
(push) (assert (= op 1)) (assert admit) (assert (> a 0)) (assert (= b 0)) (assert (consistent a b physical loans handle open retiring true)) (assert (not same-generation)) (check-sat) (pop)
(push) (assert (= op 1)) (assert admit) (assert (> a 0)) (assert (= b 0)) (assert (consistent a b physical loans handle open retiring true)) (assert (not exact-extent)) (check-sat) (pop)

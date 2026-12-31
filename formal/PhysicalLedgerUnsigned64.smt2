; Abstract 2-entry serialized trusted-host ledger accounting, full u64 domain.
; Authenticated receipt/physical reclamation are assumptions, not proven.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const size (_ BitVec 64))
(declare-const which Bool)
(declare-const reserve Bool)
(declare-const authentic Bool)
(declare-const gen (_ BitVec 64))
(define-fun wide ((v (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) v))
(define-fun max64 () (_ BitVec 64) #xffffffffffffffff)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun charge () (_ BitVec 64) (ite which a b))
(assert (= (bvadd (wide a) (wide b)) (wide used)))
(assert (bvule used cap))
(assert (distinct gen zero))
; A quarantined entry never has a live charge.
(assert (=> (= gen max64) (= charge zero)))
(define-fun room () Bool (bvule size (bvsub cap used)))
(define-fun admit () Bool (and reserve (distinct size zero) room (= charge zero) (distinct gen max64)))
(define-fun refund () Bool (and (not reserve) authentic (distinct charge zero)))
(define-fun next-charge () (_ BitVec 64) (ite admit size (ite refund zero charge)))
(define-fun a2 () (_ BitVec 64) (ite which next-charge a))
(define-fun b2 () (_ BitVec 64) (ite which b next-charge))
(define-fun used2 () (_ BitVec 64) (ite admit (bvadd used size) (ite refund (bvsub used charge) used)))
(define-fun gen2 () (_ BitVec 64) (ite refund (bvadd gen one) gen))
; 1. Java unsigned comparison guard matches the widened sum test.
(push)(assert (distinct room (bvule (bvadd (wide used) (wide size)) (wide cap))))(check-sat)(pop)
; 2. Aggregate accounting remains exact without truncation.
(push)(assert (distinct (bvadd (wide a2) (wide b2)) (wide used2)))(check-sat)(pop)
; 3. Admitted transition remains within cap.
(push)(assert (bvugt used2 cap))(check-sat)(pop)
; 4. Denial changes neither charge, aggregate nor generation.
(push)(assert (not (or admit refund)))(assert (or (distinct a a2) (distinct b b2) (distinct used used2) (distinct gen gen2)))(check-sat)(pop)
; 5. Reserve cannot overwrite a live entry.
(push)(assert admit)(assert (distinct charge zero))(check-sat)(pop)
; 6. Denied authenticity cannot trigger refund.
(push)(assert (not authentic))(assert refund)(check-sat)(pop)
; 7. Admitted refund cannot underflow aggregate.
(push)(assert refund)(assert (bvult used charge))(check-sat)(pop)
; 8. Generation strictly increases on refund, without wrap.
(push)(assert refund)(assert (bvule gen2 gen))(check-sat)(pop)
; 9. Quarantine is absorbing for this slot.
(push)(assert (= gen max64))(assert (or (distinct gen2 max64) (distinct next-charge zero)))(check-sat)(pop)
; 10. New generation remains nonzero.
(push)(assert (= gen2 zero))(check-sat)(pop)
; SAT controls: exact full-width admission, overflowing naive guard, foreign receipt denial,
; slot quarantine after final refund, and a live other entry while selected entry is empty.
(push)(assert (= cap max64))(assert (= used zero))(assert (= size max64))(assert admit)(check-sat)(pop)
(push)(assert (= cap max64))(assert (= used max64))(assert (= size one))(assert (not room))(assert (bvule (bvadd used size) cap))(check-sat)(pop)
(push)(assert (not reserve))(assert (not authentic))(assert (distinct charge zero))(assert (not refund))(check-sat)(pop)
(push)(assert refund)(assert (= gen (bvsub max64 one)))(assert (= gen2 max64))(check-sat)(pop)
(push)(assert admit)(assert (distinct used zero))(check-sat)(pop)

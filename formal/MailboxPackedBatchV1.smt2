; Serialized aggregate model of native batch staging, publication and rollback.
; Stable caller inputs and exclusive mailbox gate assumed. No C# refinement.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const bytecap Int)
(declare-const q Int)
(declare-const qb Int)
(declare-const s Int)
(declare-const sb Int)
(declare-const n Int)
(declare-const total Int)
(declare-const physical Int)
(declare-const op Int)
(declare-const len Int)
(define-fun inv ((Q Int)(B Int)(S Int)(T Int)(P Int)) Bool
 (and (<= 0 Q cap) (<= 0 B bytecap) (<= 0 S n) (<= 0 T total)
      (<= (+ Q n) cap) (<= (+ B total) bytecap)
      (= P (+ Q S)) (=> (= S 0) (= T 0)) (=> (= S n) (= T total))))
(assert (and (> cap 0) (> bytecap 0) (<= 1 n cap) (<= 0 total bytecap)))
(assert (inv q qb s sb physical))
; Stage one frame, publish all, or abort. Aggregate byte plan must match at last frame.
(define-fun stage () Bool (and (= op 0) (< s n) (<= 0 len 4096) (<= (+ sb len) total)
   (=> (= (+ s 1) n) (= (+ sb len) total))))
(define-fun publish () Bool (and (= op 1) (= s n)))
(define-fun abort () Bool (= op 2))
; Terminal publish/abort ends transaction; next active plan is zero.
(define-fun qn () Int (+ q (ite publish s 0)))
(define-fun bn () Int (+ qb (ite publish sb 0)))
(define-fun sn () Int (ite (or publish abort) 0 (+ s (ite stage 1 0))))
(define-fun tn () Int (ite (or publish abort) 0 (+ sb (ite stage len 0))))
(define-fun pn () Int (+ physical (ite stage 1 (ite abort (- s) 0))))
; 1: staging preserves active invariant.
(push) (assert stage) (assert (not (inv qn bn sn tn pn))) (check-sat) (pop)
; 2: physical conservation on all transitions.
(push) (assert (distinct pn (+ qn sn))) (check-sat) (pop)
; 3: stage and abort do not publish entries or bytes.
(push) (assert (not publish)) (assert (or (distinct qn q) (distinct bn qb))) (check-sat) (pop)
; 4: incomplete staging cannot publish.
(push) (assert (< s n)) (assert publish) (check-sat) (pop)
; 5: commit publishes exact count and planned bytes, no staging remains.
(push) (assert publish) (assert (or (distinct qn (+ q n)) (distinct bn (+ qb total)) (distinct sn 0) (distinct tn 0))) (check-sat) (pop)
; 6: terminal physical capacity and byte bounds.
(push) (assert (or (< pn 0) (> pn cap) (< bn 0) (> bn bytecap))) (check-sat) (pop)
; 7: abort refunds exactly staged receipts and leaves prior queue intact.
(push) (assert abort) (assert (or (distinct pn q) (distinct sn 0) (distinct tn 0) (distinct qn q) (distinct bn qb))) (check-sat) (pop)
; 8: rejected transition preserves all state.
(push) (assert (not (or stage publish abort))) (assert (or (distinct qn q) (distinct bn qb) (distinct sn s) (distinct tn sb) (distinct pn physical))) (check-sat) (pop)
; 9-12: healthy commit, healthy rollback, partial-publication mutant, leaked-receipt mutant.
(push) (assert publish) (assert (> total 0)) (check-sat) (pop)
(push) (assert abort) (assert (> s 0)) (assert (< s n)) (check-sat) (pop)
(push) (assert (= op 1)) (assert (< 0 s n)) (assert (distinct (+ q s) qn)) (check-sat) (pop)
(push) (assert abort) (assert (> s 0)) (assert (distinct physical pn)) (check-sat) (pop)

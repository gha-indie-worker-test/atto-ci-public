; Two live ledgers, two slots per ledger, two pools. Mathematical integers
; bounded to u64. Trusted receipts, serialized operation, no physical I/O model.
(set-logic QF_AUFLIA)
(define-fun M () Int 18446744073709551615)
(declare-const cap0 (Array Int Int))(declare-const cap1 (Array Int Int))
(declare-const used0 (Array Int Int))(declare-const used1 (Array Int Int))
(declare-const live (Array Int Bool))(declare-const gen (Array Int Int))
(declare-const cost0 (Array Int Int))(declare-const cost1 (Array Int Int))
(declare-const owner Int)(declare-const slot Int)(declare-const issuer Int)
(declare-const receiptGen Int)(declare-const op Int)(declare-const selected Bool)
(declare-const q0 Int)(declare-const q1 Int)
(define-fun u64 ((n Int)) Bool (and (<= 0 n) (<= n M)))
(define-fun entry ((s Int)(a (Array Int Bool))(g (Array Int Int))(c0 (Array Int Int))(c1 (Array Int Int))) Bool
  (and (<= 1 (select g s)) (<= (select g s) M)
       (u64 (select c0 s)) (u64 (select c1 s))
       (ite (select a s) (< (select g s) M) (and (= (select c0 s) 0) (= (select c1 s) 0)))))
(define-fun ledger ((l Int)(u0 (Array Int Int))(u1 (Array Int Int))(c0 (Array Int Int))(c1 (Array Int Int))) Bool
  (and (u64 (select cap0 l)) (u64 (select cap1 l))
       (<= 0 (select u0 l) (select cap0 l)) (<= 0 (select u1 l) (select cap1 l))
       (= (select u0 l) (+ (select c0 (* 2 l)) (select c0 (+ (* 2 l) 1))))
       (= (select u1 l) (+ (select c1 (* 2 l)) (select c1 (+ (* 2 l) 1))))))
(define-fun inv ((a (Array Int Bool))(g (Array Int Int))(c0 (Array Int Int))(c1 (Array Int Int))(u0 (Array Int Int))(u1 (Array Int Int))) Bool
  (and (entry 0 a g c0 c1) (entry 1 a g c0 c1) (entry 2 a g c0 c1) (entry 3 a g c0 c1)
       (ledger 0 u0 u1 c0 c1) (ledger 1 u0 u1 c0 c1)))
(assert (inv live gen cost0 cost1 used0 used1))
(assert (and (<= 0 owner 1) (<= 0 slot 1) (<= 0 issuer 1) (<= 1 receiptGen M) (<= 0 op 1) (u64 q0) (u64 q1)))
(define-fun i () Int (+ (* 2 owner) slot))
(define-fun peer () Int (- 1 owner))
(define-fun free () Bool (and (not (select live i)) (< (select gen i) M)))
(define-fun fit0 () Bool (<= q0 (- (select cap0 owner) (select used0 owner))))
(define-fun fit1 () Bool (<= q1 (- (select cap1 owner) (select used1 owner))))
(define-fun reserve () Bool (and (= op 0) selected free fit0 fit1))
(define-fun ack () Bool (and (= op 1) (= issuer owner) (= receiptGen (select gen i)) (select live i)))
(define-fun live2 () (Array Int Bool) (ite reserve (store live i true) (ite ack (store live i false) live)))
(define-fun gen2 () (Array Int Int) (ite ack (store gen i (+ (select gen i) 1)) gen))
(define-fun cost02 () (Array Int Int) (ite reserve (store cost0 i q0) (ite ack (store cost0 i 0) cost0)))
(define-fun cost12 () (Array Int Int) (ite reserve (store cost1 i q1) (ite ack (store cost1 i 0) cost1)))
(define-fun used02 () (Array Int Int) (ite reserve (store used0 owner (+ (select used0 owner) q0)) (ite ack (store used0 owner (- (select used0 owner) (select cost0 i))) used0)))
(define-fun used12 () (Array Int Int) (ite reserve (store used1 owner (+ (select used1 owner) q1)) (ite ack (store used1 owner (- (select used1 owner) (select cost1 i))) used1)))
(define-fun changed () Bool (or (distinct live live2) (distinct gen gen2) (distinct cost0 cost02) (distinct cost1 cost12) (distinct used0 used02) (distinct used1 used12)))
; 1 inductive preservation
(push)(assert (not (inv live2 gen2 cost02 cost12 used02 used12)))(check-sat)(pop)
; 2 denial stutters
(push)(assert (and (not reserve) (not ack) changed))(check-sat)(pop)
; 3 foreign receipt cannot mutate
(push)(assert (and (= op 1) (distinct issuer owner) changed))(check-sat)(pop)
; 4 stale generation cannot mutate
(push)(assert (and (= op 1) (distinct receiptGen (select gen i)) changed))(check-sat)(pop)
; 5 inactive receipt cannot mutate
(push)(assert (and (= op 1) (not (select live i)) changed))(check-sat)(pop)
; 6 peer frame: counters AND both entries
(push)(assert (or (distinct (select used0 peer) (select used02 peer)) (distinct (select used1 peer) (select used12 peer))
  (distinct (select live (* 2 peer)) (select live2 (* 2 peer))) (distinct (select live (+ (* 2 peer) 1)) (select live2 (+ (* 2 peer) 1)))
  (distinct (select gen (* 2 peer)) (select gen2 (* 2 peer))) (distinct (select gen (+ (* 2 peer) 1)) (select gen2 (+ (* 2 peer) 1)))
  (distinct (select cost0 (* 2 peer)) (select cost02 (* 2 peer))) (distinct (select cost0 (+ (* 2 peer) 1)) (select cost02 (+ (* 2 peer) 1)))
  (distinct (select cost1 (* 2 peer)) (select cost12 (* 2 peer))) (distinct (select cost1 (+ (* 2 peer) 1)) (select cost12 (+ (* 2 peer) 1)))))(check-sat)(pop)
; 7 successful acknowledgement advances generation, even at upper boundary
(push)(assert (and ack (not (= (select gen2 i) (+ receiptGen 1)))))(check-sat)(pop)
; 8 same historical receipt remains invalid on subsequent reuse (reserve preserves generation)
(push)(assert (and ack (< (select gen2 i) M) (= receiptGen (select gen2 i))))(check-sat)(pop)
; 9 exhausted slot cannot be reactivated
(push)(assert (and (= (select gen i) M) (select live2 i)))(check-sat)(pop)
; 10 exact two-pool refund
(push)(assert (and ack (or (distinct (- (select used0 owner) (select used02 owner)) (select cost0 i)) (distinct (- (select used1 owner) (select used12 owner)) (select cost1 i)))))(check-sat)(pop)
; 11 exact two-pool debit
(push)(assert (and reserve (or (distinct (- (select used02 owner) (select used0 owner)) q0) (distinct (- (select used12 owner) (select used1 owner)) q1))))(check-sat)(pop)
; 12 reservation does not advance generation
(push)(assert (and reserve (distinct gen gen2)))(check-sat)(pop)
; 13 selected zero-charge request consumes a slot if free
(push)(assert (and (= op 0) selected free (= q0 0) (= q1 0) (not (select live2 i))))(check-sat)(pop)
; 14 empty selection cannot reserve
(push)(assert (and (= op 0) (not selected) changed))(check-sat)(pop)
; Weakened guard / update controls: demonstrate concrete counterexample existence.
; A foreign receipt admitted by removing issuer equality.
(push)(assert (and (= op 1) (distinct issuer owner) (= receiptGen (select gen i)) (select live i) (not ack)))(check-sat)(pop)
; A stale receipt admitted by removing generation equality.
(push)(assert (and (= op 1) (= issuer owner) (distinct receiptGen (select gen i)) (select live i) (not ack)))(check-sat)(pop)
; Missing second capacity guard admits an over-capacity debit.
(push)(assert (and (= op 0) selected free fit0 (not fit1) (> (+ (select used1 owner) q1) (select cap1 owner))))(check-sat)(pop)
; Missing second refund creates a nonconserving ledger.
(push)(assert (and ack (> (select cost1 i) 0) (not (inv live2 gen2 cost02 cost12 used02 used1))))(check-sat)(pop)
; Omitted generation advance leaves a reusable slot accepting its historical receipt after reactivation.
(push)(assert (and ack (< (select gen i) M) (= receiptGen (select gen i)) (not (select live2 i))))(check-sat)(pop)

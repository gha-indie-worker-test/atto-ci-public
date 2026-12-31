; Four concrete slots, two pools, arbitrary nonnegative integer charges.
; Atomic store abstraction of ledger slot update, not a C++ memory-order proof.
(set-logic QF_AUFLIA)
(declare-const a (Array Int Int))
(declare-const b (Array Int Int))
(declare-const live (Array Int Bool))
(declare-const ca Int)
(declare-const cb Int)
(declare-const ua Int)
(declare-const ub Int)
(declare-const i Int)
(declare-const x Int)
(declare-const y Int)
(declare-const op Int)
(declare-const auth Bool)
(define-fun total ((v (Array Int Int))) Int (+ (select v 0) (select v 1) (select v 2) (select v 3)))
(define-fun slot ((j Int)) Bool (and (>= (select a j) 0) (>= (select b j) 0) (=> (not (select live j)) (and (= (select a j) 0) (= (select b j) 0)))))
(assert (and (<= 0 i 3) (>= x 0) (>= y 0) (>= ca 0) (>= cb 0) (slot 0) (slot 1) (slot 2) (slot 3) (= ua (total a)) (= ub (total b)) (<= 0 ua ca) (<= 0 ub cb)))
(define-fun admit () Bool (and (= op 0) (not (select live i)) (<= x (- ca ua)) (<= y (- cb ub))))
(define-fun reclaim () Bool (and (= op 1) auth (select live i)))
(define-fun A () (Array Int Int) (ite admit (store a i x) (ite reclaim (store a i 0) a)))
(define-fun B () (Array Int Int) (ite admit (store b i y) (ite reclaim (store b i 0) b)))
(define-fun L () (Array Int Bool) (ite admit (store live i true) (ite reclaim (store live i false) live)))
(define-fun UA () Int (ite admit (+ ua x) (ite reclaim (- ua (select a i)) ua)))
(define-fun UB () Int (ite admit (+ ub y) (ite reclaim (- ub (select b i)) ub)))
(define-fun valid-next ((j Int)) Bool (and (>= (select A j) 0) (>= (select B j) 0) (=> (not (select L j)) (and (= (select A j) 0) (= (select B j) 0)))))
; 1-2: aggregate counters exactly equal the actual slot sums after each step.
(push)(assert (distinct UA (total A)))(check-sat)(pop)
(push)(assert (distinct UB (total B)))(check-sat)(pop)
; 3-4: capacity and all slot-local validity preserved.
(push)(assert (not (and (<= 0 UA ca) (<= 0 UB cb))))(check-sat)(pop)
(push)(assert (not (and (valid-next 0) (valid-next 1) (valid-next 2) (valid-next 3))))(check-sat)(pop)
; 5-6: failed admission or unauthorized reclaim leaves the entire ledger unchanged.
(push)(assert (not (or admit reclaim)))(assert (or (distinct A a) (distinct B b) (distinct L live) (distinct UA ua) (distinct UB ub)))(check-sat)(pop)
(push)(assert (= op 1))(assert (not auth))(assert (or (distinct A a) (distinct B b) (distinct L live) (distinct UA ua) (distinct UB ub)))(check-sat)(pop)
; 7: unrelated slot is untouched.
(declare-const j Int)
(push)(assert (<= 0 j 3))(assert (distinct i j))(assert (or (distinct (select A j) (select a j)) (distinct (select B j) (select b j)) (distinct (select L j) (select live j))))(check-sat)(pop)
; 8: successful reclaim zeros selected charges and refunds exactly those charges.
(push)(assert reclaim)(assert (or (select L i) (distinct (select A i) 0) (distinct (select B i) 0) (distinct UA (- ua (select a i))) (distinct UB (- ub (select b i)))))(check-sat)(pop)
; Positive controls: full capacity, zero-charge live slot, authenticated reclaim.
(push)(assert admit)(assert (> x 0))(assert (> y 0))(assert (= UA ca))(assert (= UB cb))(check-sat)(pop)
(push)(assert admit)(assert (= x 0))(assert (= y 0))(assert (select L i))(check-sat)(pop)
(push)(assert reclaim)(assert (> (select a i) 0))(check-sat)(pop)
; Defective controls: skip one counter increment; clear wrong slot; refund caller amount.
(push)(assert admit)(assert (> x 0))(assert (distinct ua (total A)))(check-sat)(pop)
(push)(assert reclaim)(assert (<= 0 j 3))(assert (distinct i j))(assert (> (select a i) 0))(assert (= (select a j) 0))(assert (distinct UA (total (store a j 0))))(check-sat)(pop)
(push)(assert reclaim)(assert (distinct x (select a i)))(assert (distinct (- ua x) (total A)))(check-sat)(pop)

; Exact-width arithmetic for the task v1 layout and child argument staging.
; Abstract compiler local indices and typed raw bits; no emitter refinement.
(set-logic QF_BV)
(declare-const i (_ BitVec 32))
(declare-const j (_ BitVec 32))
(declare-const locals (_ BitVec 32))
(declare-const argc (_ BitVec 32))
(declare-const hook (_ BitVec 32))
(declare-const raw (_ BitVec 64))
(declare-const small (_ BitVec 32))
(define-fun offset ((s (_ BitVec 32))) (_ BitVec 32) (bvadd (_ bv40 32) (bvmul (_ bv8 32) s)))
(define-fun base () (_ BitVec 32) (bvadd locals hook))
(define-fun scratch () (_ BitVec 32) (bvadd base (_ bv4 32)))
(define-fun addr ((s (_ BitVec 32))) (_ BitVec 32) (bvadd scratch s))
(assert (and (bvult i (_ bv64 32)) (bvult j (_ bv64 32))
 (bvule locals (_ bv64 32)) (bvule argc (_ bv64 32)) (bvule hook (_ bv1 32))))
; All full-width slots lie within 40..552.
(push) (assert (or (bvult (offset i) (_ bv40 32)) (bvugt (bvadd (offset i) (_ bv8 32)) (_ bv552 32)))) (check-sat) (pop)
; Alignment.
(push) (assert (distinct (bvand (offset i) (_ bv7 32)) (_ bv0 32))) (check-sat) (pop)
; Distinct slots are disjoint.
(push) (assert (bvult i j)) (assert (bvugt (bvadd (offset i) (_ bv8 32)) (offset j))) (check-sat) (pop)
; Scratch starts after frame locals and all four per-turn control locals.
(push) (assert (bvult i argc)) (assert (bvule (addr i) (bvadd base (_ bv3 32)))) (check-sat) (pop)
; Scratch indices stay within bounded local inventory.
(push) (assert (bvult i argc)) (assert (bvuge (addr i) (_ bv133 32))) (check-sat) (pop)
; Scratch indices are distinct.
(push) (assert (bvult i argc)) (assert (bvult j argc)) (assert (distinct i j)) (assert (= (addr i) (addr j))) (check-sat) (pop)
; i32 unsigned extension followed by wrap preserves all bits.
(push) (assert (distinct ((_ extract 31 0) ((_ zero_extend 32) small)) small)) (check-sat) (pop)
; i32 staged representation has zero upper half.
(push) (assert (distinct ((_ extract 63 32) ((_ zero_extend 32) small)) (_ bv0 32))) (check-sat) (pop)
; Max slot ends exactly at frame end; max scratch index is 132.
(push) (assert (= i (_ bv63 32))) (assert (= locals (_ bv64 32))) (assert (= hook (_ bv1 32))) (assert (= argc (_ bv64 32)))
(assert (or (distinct (bvadd (offset i) (_ bv8 32)) (_ bv552 32)) (distinct (addr i) (_ bv132 32)))) (check-sat) (pop)
; Nonvacuity and seeded overlap witnesses.
(push) (assert (= i (_ bv63 32))) (assert (= locals (_ bv64 32))) (assert (= hook (_ bv1 32))) (assert (= argc (_ bv64 32))) (assert (= (addr i) (_ bv132 32))) (check-sat) (pop)
(push) (assert (= i (_ bv0 32))) (assert (= argc (_ bv1 32))) (assert (= (bvadd base i) base)) (check-sat) (pop)
(push) (assert (= i (_ bv63 32))) (assert (bvugt (bvadd (offset i) (_ bv8 32)) (_ bv551 32))) (check-sat) (pop)
(push) (assert (= small #xffffffff)) (assert (= ((_ zero_extend 32) small) #x00000000ffffffff)) (check-sat) (pop)

; HOST_ONLY: aggregate scan of an immutable live-slot inventory at atomic STOP.
; Positive extents; pinned and unpinned inputs are a disjoint partition.
(set-logic QF_LIA)
(declare-const pn Int) (declare-const un Int)
(declare-const pb Int) (declare-const ub Int)
(declare-const oldRetiring Int)
(declare-const pLeft Int) (declare-const uLeft Int)
(declare-const pBytes Int) (declare-const uBytes Int)
(declare-const retained Int) (declare-const refunded Int)
(declare-const retiring Int) (declare-const charged Int)
(declare-const extent Int) (declare-const pinned Bool)
(define-fun partition ((n Int) (b Int)) Bool
 (and (>= n 0) (>= b n) (= (= n 0) (= b 0))))
(define-fun initial () Bool
 (and (partition pn pb) (partition un ub) (>= oldRetiring 0)))
(define-fun inv ((P Int) (U Int) (PB Int) (UB Int) (K Int) (F Int) (T Int) (C Int)) Bool
 (and initial (<= P pn) (<= U un) (partition P PB) (partition U UB)
      (partition (- pn P) K) (partition (- un U) F)
      (= (+ PB K) pb) (= (+ UB F) ub)
      (= T (+ oldRetiring K)) (= C (+ PB UB T))))
(define-fun before () Bool (inv pLeft uLeft pBytes uBytes retained refunded retiring charged))
; Caller selects a real next slot from the authenticated remaining inventory.
; Its extent must leave a feasible positive-extent partition after removal.
(define-fun enabled () Bool
 (and (> extent 0)
      (ite pinned (and (> pLeft 0) (partition (- pLeft 1) (- pBytes extent)))
                  (and (> uLeft 0) (partition (- uLeft 1) (- uBytes extent))))))
(define-fun p2 () Int (- pLeft (ite pinned 1 0)))
(define-fun u2 () Int (- uLeft (ite pinned 0 1)))
(define-fun pb2 () Int (- pBytes (ite pinned extent 0)))
(define-fun ub2 () Int (- uBytes (ite pinned 0 extent)))
(define-fun k2 () Int (+ retained (ite pinned extent 0)))
(define-fun f2 () Int (+ refunded (ite pinned 0 extent)))
(define-fun t2 () Int (+ retiring (ite pinned extent 0)))
(define-fun c2 () Int (- charged (ite pinned 0 extent)))
; Base and inductive preservation for an arbitrary number of slots.
(push) (assert initial) (assert (not (inv pn un pb ub 0 0 oldRetiring (+ pb ub oldRetiring)))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not (inv p2 u2 pb2 ub2 k2 f2 t2 c2))) (check-sat) (pop)
; Pinned slots remain charged; unpinned slots refund exactly once per scan step.
(push) (assert before) (assert enabled) (assert pinned) (assert (or (not (= c2 charged)) (not (= t2 (+ retiring extent))))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not pinned)) (assert (or (not (= c2 (- charged extent))) (not (= t2 retiring)))) (check-sat) (pop)
; Completion has no live inventory left, exact retained/refunded totals.
(push) (assert before) (assert (= pLeft 0)) (assert (= uLeft 0))
 (assert (or (not (= (+ pBytes uBytes) 0)) (not (= retained pb)) (not (= refunded ub))
             (not (= retiring (+ oldRetiring pb))) (not (= charged (+ oldRetiring pb))))) (check-sat) (pop)
(push) (assert before) (assert (= pLeft 0)) (assert (= uLeft 0)) (assert enabled) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not (= (+ p2 u2) (- (+ pLeft uLeft) 1)))) (check-sat) (pop)
; Nonvacuity: pinned/unpinned steps, large completed inventory, defective refund rule.
(push) (assert before) (assert enabled) (assert pinned) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not pinned)) (check-sat) (pop)
(push) (assert before) (assert (> pn 1000000)) (assert (> un 1000000)) (assert (= pLeft 0)) (assert (= uLeft 0)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert pinned) (assert (not (inv p2 u2 pb2 ub2 k2 f2 t2 (- charged extent)))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not pinned)) (assert (not (inv p2 u2 pb2 ub2 k2 f2 t2 charged))) (check-sat) (pop)

; Owner-local bump Array append, arbitrary mathematical widths.
; Assumes authenticated live owner, exclusive mutation, positive capacity,
; pre-existing charge and checked offset alignment. No pointer or guest proof.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const c Int)
(declare-const used Int)
(declare-const budget Int)
(declare-const pad Int)
(declare-const live Bool)
(declare-const exclusive Bool)
(declare-const alloc_ok Bool)
(define-fun inv ((l Int) (k Int) (u Int)) Bool
  (and (<= 0 l k) (> k 0) (<= (* 8 k) u budget) (<= budget 16777216)))
(assert (inv n c used))
(assert (<= 0 pad 7))
(define-fun grow () Bool (= n c))
(define-fun charge () Int (ite grow (+ pad (* 16 c)) 0))
(define-fun admit () Bool
  (and live exclusive (or (not grow) (and alloc_ok (<= (+ used charge) budget)))))
(define-fun nn () Int (ite admit (+ n 1) n))
(define-fun nc () Int (ite (and admit grow) (* 2 c) c))
(define-fun nu () Int (ite admit (+ used charge) used))
; Inductive length/capacity and budget conservation.
(push)(assert (not (inv nn nc nu)))(check-sat)(pop)
; Rejects are observationally atomic at metadata level.
(push)(assert (not admit))(assert (or (distinct nn n) (distinct nc c) (distinct nu used)))(check-sat)(pop)
; No mutation without live exclusive authority.
(push)(assert (or (not live) (not exclusive)))(assert admit)(check-sat)(pop)
; Spare capacity cannot charge new allocation.
(push)(assert (not grow))(assert (distinct nu used))(check-sat)(pop)
; Successful relocation charges all of the replacement while retaining old charge.
(push)(assert (and grow admit))(assert (distinct nu (+ used pad (* 8 nc))))(check-sat)(pop)
; Newly appended cell is wholly in the new allocation, with no signed truncation.
(push)(assert admit)(assert (or (< (* 8 n) 0) (> (+ (* 8 n) 8) (* 8 nc))))(check-sat)(pop)
; Capacity is bounded before any 32-bit offset conversion.
(push)(assert admit)(assert (> (* 8 nc) 16777216))(check-sat)(pop)
; A failed allocation cannot publish changed length.
(push)(assert (and grow (not alloc_ok)))(assert (distinct nn n))(check-sat)(pop)
; Old and new byte intervals cannot overlap in a bump arena.
(declare-const old_start Int)
(assert (and (>= old_start 0) (<= (+ old_start (* 8 c)) used)))
(push)(assert (and admit grow))(assert (< (+ used pad) (+ old_start (* 8 c))))(check-sat)(pop)
; Replacement and all initialized cells fit the admitted region.
(push)(assert (and admit grow))(assert (> (+ used pad (* 8 nc)) budget))(check-sat)(pop)
; Nonvacuity: both actual append paths are possible.
(push)(assert (and admit (not grow)))(check-sat)(pop)
(push)(assert (and admit grow))(check-sat)(pop)
; Mutants: refund old capacity to admit over-budget growth; ignore live loan;
; publish on failed allocation; omit doubling in full array.
(push)(assert (and live exclusive grow alloc_ok (<= (+ used pad (* 8 c)) budget) (> (+ used charge) budget)))(check-sat)(pop)
(push)(assert (and live (not exclusive) (not grow)))(check-sat)(pop)
(push)(assert (and grow (not alloc_ok) (not admit)))(assert (distinct (+ n 1) n))(check-sat)(pop)
(push)(assert (and grow admit))(assert (> (+ n 1) c))(check-sat)(pop)

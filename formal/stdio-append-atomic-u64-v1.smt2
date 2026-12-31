; MODEL_ONLY: portable atomic append to a bounded byte record.
; Invalid current length or separator length must reject without mutation.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const payload (_ BitVec 64))
(declare-const sep (_ BitVec 64))
(define-fun remaining () (_ BitVec 64) (bvsub cap used))
(define-fun admit () Bool
  (and (bvule used cap) (bvule sep (_ bv1 64))
       (bvule sep remaining) (bvule payload (bvsub remaining sep))))
(define-fun wide () (_ BitVec 66)
  (bvadd ((_ zero_extend 2) used)
         (bvadd ((_ zero_extend 2) sep) ((_ zero_extend 2) payload))))
(define-fun oracle () Bool
  (and (bvule used cap) (bvule sep (_ bv1 64))
       (bvule wide ((_ zero_extend 2) cap))))
(define-fun next () (_ BitVec 64)
  (ite admit (bvadd used (bvadd sep payload)) used))
; 1: admission equals widened oracle, including malformed inputs.
(push)(assert (distinct admit oracle))(check-sat)(pop)
; 2: rejection leaves current byte count unchanged.
(push)(assert (not admit))(assert (distinct next used))(check-sat)(pop)
; 3: valid current byte count remains within capacity.
(push)(assert (bvule used cap))(assert (bvugt next cap))(check-sat)(pop)
; 4: admission preserves exact mathematical length.
(push)(assert admit)(assert (distinct ((_ zero_extend 2) next) wide))(check-sat)(pop)
; 5: omission of the current-length guard is detectable.
(push)(assert (bvugt used cap))(assert (bvule sep (_ bv1 64)))
(assert (bvule sep remaining))(assert (bvule payload (bvsub remaining sep)))(check-sat)(pop)
; 6: omission of separator-domain guard is detectable.
(push)(assert (bvule used cap))(assert (bvugt sep (_ bv1 64)))
(assert (bvule sep remaining))(assert (bvule payload (bvsub remaining sep)))(check-sat)(pop)
; 7: updating a rejected append can corrupt the length.
(push)(assert (bvule used cap))(assert (not admit))
(assert (distinct (bvadd used (bvadd sep payload)) used))(check-sat)(pop)
; 8: exact capacity is accepted, including a nonempty separator.
(push)(assert admit)(assert (= sep (_ bv1 64)))(assert (= next cap))(check-sat)(pop)

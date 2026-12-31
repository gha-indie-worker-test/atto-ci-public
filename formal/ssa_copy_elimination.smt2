(set-logic QF_AUFBV)
(declare-const mem (Array (_ BitVec 3) (_ BitVec 64)))
(declare-const s (_ BitVec 3))
(declare-const d (_ BitVec 3))
(declare-const probe (_ BitVec 3))
(declare-const boolean Bool)
(assert (bvult s (_ bv6 3)))
(assert (bvult d (_ bv6 3)))
(define-fun temp () (_ BitVec 3) (_ bv6 3))
(define-fun memory ((p (_ BitVec 3))) Bool (bvuge p (_ bv2 3)))
(define-fun source () (_ BitVec 64) (select mem s))
(define-fun payload () (_ BitVec 64)
  (ite (and boolean (memory s)) ((_ zero_extend 56) ((_ extract 7 0) source)) source))
(assert (=> boolean (or (= payload (_ bv0 64)) (= payload (_ bv1 64)))))
(define-fun write_value ((old (_ BitVec 64)) (v (_ BitVec 64))) (_ BitVec 64)
  (ite (and boolean (memory d)) (concat ((_ extract 63 8) old) ((_ extract 7 0) v)) v))
(define-fun staged () (Array (_ BitVec 3) (_ BitVec 64)) (store mem temp payload))
(define-fun baseline () (Array (_ BitVec 3) (_ BitVec 64))
  (store staged d (write_value (select staged d) (select staged temp))))
(define-fun direct () (Array (_ BitVec 3) (_ BitVec 64))
  (store mem d (write_value (select mem d) payload)))
(define-fun optimized () (Array (_ BitVec 3) (_ BitVec 64))
  (ite (= s d) mem (ite (and (memory s) (memory d)) baseline direct)))
; Same-cell copies can be omitted, with canonical source and private temporary.
(push)(assert (= s d))(assert (distinct direct mem))(check-sat)(pop)
; Optimized and staged copies agree on every non-temporary cell.
(push)(assert (distinct probe temp))(assert (distinct (select optimized probe) (select baseline probe)))(check-sat)(pop)
; Every unrelated physical cell is preserved.
(push)(assert (distinct probe temp d))(assert (distinct (select optimized probe) (select mem probe)))(check-sat)(pop)
; Boolean memory writes preserve the upper seven bytes.
(push)(assert boolean)(assert (memory d))(assert (distinct ((_ extract 63 8) (select optimized d)) ((_ extract 63 8) (select mem d))))(check-sat)(pop)
; Boolean register destinations retain the canonical source payload.
(push)(assert boolean)(assert (not (memory d)))(assert (distinct (select optimized d) payload))(check-sat)(pop)
; Dropping a nonidentity transfer can change observable state.
(push)(assert (distinct s d))(assert (distinct (select optimized d) (select mem d)))(check-sat)(pop)
; Overwide Boolean memory stores can destroy adjacent bytes.
(push)(assert boolean)(assert (memory d))(assert (distinct s d))(assert (distinct payload (select optimized d)))(check-sat)(pop)

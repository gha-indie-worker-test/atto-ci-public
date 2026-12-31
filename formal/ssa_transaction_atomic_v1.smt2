(set-logic QF_AUFBV)
; Abstract single-threaded two-operation transaction, arithmetic validity flags
; and candidate payloads supplied by independently checked arithmetic.
(declare-const mem (Array (_ BitVec 8) (_ BitVec 64)))
(declare-const p (_ BitVec 8))
(declare-const q (_ BitVec 8))
(declare-const probe (_ BitVec 8))
(declare-const x (_ BitVec 64))
(declare-const y (_ BitVec 64))
(declare-const ok1 Bool)
(declare-const ok2 Bool)
(define-fun ok () Bool (and ok1 ok2))
(define-fun out () (Array (_ BitVec 8) (_ BitVec 64))
  (ite ok (store (store mem p x) q y) mem))
(define-fun eager () (Array (_ BitVec 8) (_ BitVec 64))
  (ite ok1 (ite ok2 (store (store mem p x) q y) (store mem p x)) mem))
; First and second failures preserve the whole abstract state.
(push)(assert (not ok1))(assert (distinct out mem))(check-sat)(pop)
(push)(assert ok1)(assert (not ok2))(assert (distinct out mem))(check-sat)(pop)
; Success writes both payloads, given distinct destinations.
(push)(assert ok)(assert (distinct p q))(assert (distinct (select out p) x))(check-sat)(pop)
(push)(assert ok)(assert (distinct p q))(assert (distinct (select out q) y))(check-sat)(pop)
; Other cells unchanged even on successful commit.
(push)(assert (distinct probe p))(assert (distinct probe q))(assert (distinct (select out probe) (select mem probe)))(check-sat)(pop)
; Order of the two stores is immaterial for distinct addresses.
(push)(assert ok)(assert (distinct p q))(assert (distinct out (store (store mem q y) p x)))(check-sat)(pop)
; A snapshot rollback variant is observationally equivalent on late failure.
(push)(assert ok1)(assert (not ok2))(assert (distinct (store eager p (select mem p)) out))(check-sat)(pop)
; Eager publication can fail on the second operation.
(push)(assert ok1)(assert (not ok2))(assert (distinct eager out))(check-sat)(pop)
; Clearing the second destination on late failure is not rollback.
(push)(assert ok1)(assert (not ok2))(assert (distinct (store mem q (_ bv0 64)) out))(check-sat)(pop)
; Aliased destination can overwrite the first result.
(push)(assert ok)(assert (= p q))(assert (distinct x y))(assert (distinct (select out p) x))(check-sat)(pop)

(set-logic QF_AUFBV)
; Abstract slot assignment and a live value's payload, assuming verified interference.
(declare-const mem (Array (_ BitVec 8) (_ BitVec 64)))
(declare-const a (_ BitVec 8))
(declare-const b (_ BitVec 8))
(declare-const x (_ BitVec 64))
(declare-const y (_ BitVec 64))
(declare-const live Bool)
(assert (=> live (distinct a b)))
(assert (= (select mem a) x))
; Write a new value to b. A surviving value in a remains intact.
(push)(assert live)(assert (distinct (select (store mem b y) a) x))(check-sat)(pop)
; The new value is always readable in its assigned slot.
(push)(assert (distinct (select (store mem b y) b) y))(check-sat)(pop)
; A copy into a reused slot reads the source snapshot before committing.
(push)(assert (= a b))(assert (distinct (store mem b (select mem a)) mem))(check-sat)(pop)
; A dead old value may be overwritten; an observable difference is possible.
(push)(assert (not live))(assert (= a b))(assert (distinct x y))(assert (distinct (select (store mem b y) a) x))(check-sat)(pop)
; Removing the live/interference precondition admits a clobber.
(reset)
(set-logic QF_AUFBV)
(declare-const m (Array (_ BitVec 8) (_ BitVec 64)))
(declare-const slot (_ BitVec 8))
(declare-const v (_ BitVec 64))
(assert (distinct (select m slot) v))
(assert (distinct (select (store m slot v) slot) (select m slot)))
(check-sat)

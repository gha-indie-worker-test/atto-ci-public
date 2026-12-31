; Aggregate atomic continuation snapshot reference. Full unsigned 64-bit version.
; Exhaustion disables admission permanently, but close and authenticated cleanup continue.
; Coherent snapshots and one-shot authenticated receipts are assumptions, not proved here.
(set-logic QF_BV)
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun maxv () (_ BitVec 64) #xffffffffffffffff)
(declare-const cap (_ BitVec 64))
(declare-const n (_ BitVec 64))
(declare-const debt (_ BitVec 64))
(declare-const v (_ BitVec 64))
(declare-const closed Bool)
(declare-const authenticated Bool)
(declare-const op (_ BitVec 3))
(define-fun inv ((x (_ BitVec 64)) (d (_ BitVec 64))) Bool
  (and (bvule d x) (bvule x cap)))
(define-fun can-admit ((x (_ BitVec 64)) (ver (_ BitVec 64)) (c Bool)) Bool
  (and (not c) (distinct ver maxv) (bvult x cap)))
(define-fun admit () Bool (and (= op #b000) (can-admit n v closed)))
(define-fun retire () Bool (and (= op #b001) authenticated (bvult debt n)))
(define-fun settle () Bool (and (= op #b010) authenticated (distinct debt zero)))
(define-fun close () Bool (and (= op #b011) (not closed)))
(define-fun changed () Bool (or admit retire settle close))
(define-fun bump ((ver (_ BitVec 64))) (_ BitVec 64)
  (ite (= ver maxv) maxv (bvadd ver one)))
(define-fun nn () (_ BitVec 64) (ite admit (bvadd n one) (ite settle (bvsub n one) n)))
(define-fun dd () (_ BitVec 64) (ite retire (bvadd debt one) (ite settle (bvsub debt one) debt)))
(define-fun vv () (_ BitVec 64) (ite changed (bump v) v))
(define-fun cc () Bool (or closed close))
; A delayed request was eligible at the coherent pre-state; it uses an atomic
; version comparison at the commit point, never trusting a saturated snapshot.
(define-fun commit-old () Bool (and (can-admit n v closed) (= vv v)))
(define-fun after-old () (_ BitVec 64) (ite commit-old (bvadd nn one) nn))
(define-fun after-ver () (_ BitVec 64) (ite commit-old (bump vv) vv))
(assert (inv n debt))
; Safety queries, all UNSAT.
; 1: initial empty state is valid.
(push)(assert (not (inv zero zero)))(check-sat)(pop)
; 2: inductive count/capacity invariant.
(push)(assert (not (inv nn dd)))(check-sat)(pop)
; 3: version never wraps or decreases.
(push)(assert (bvult vv v))(check-sat)(pop)
; 4: saturation is absorbing, including cleanup.
(push)(assert (= v maxv))(assert (distinct vv maxv))(check-sat)(pop)
; 5: admission denied at saturation.
(push)(assert (= v maxv))(assert admit)(check-sat)(pop)
; 6: physical retirement cannot refund capacity.
(push)(assert retire)(assert (distinct nn n))(check-sat)(pop)
; 7: authenticated settlement remains enabled at saturation.
(push)(assert (= v maxv))(assert (= op #b010))(assert authenticated)(assert (distinct debt zero))(assert (not settle))(check-sat)(pop)
; 8: close remains enabled at saturation.
(push)(assert (= v maxv))(assert (= op #b011))(assert (not closed))(assert (not close))(check-sat)(pop)
; 9: no stale commit after any state-changing operation.
(push)(assert changed)(assert commit-old)(check-sat)(pop)
; 10: no delayed commit after close.
(push)(assert cc)(assert commit-old)(check-sat)(pop)
; 11: composed capacity preservation, including last credit race.
(push)(assert (not (inv after-old dd)))(check-sat)(pop)
; 12: unauthenticated retire/settle cannot change state.
(push)(assert (or (= op #b001) (= op #b010)))(assert (not authenticated))(assert changed)(check-sat)(pop)
; 13: retirement remains enabled at saturation.
(push)(assert (= v maxv))(assert (= op #b001))(assert authenticated)(assert (bvult debt n))(assert (not retire))(check-sat)(pop)
; 14: closure monotonicity.
(push)(assert closed)(assert (not cc))(check-sat)(pop)
; 15: rejected operation stutters exactly.
(push)(assert (not changed))(assert (or (distinct nn n)(distinct dd debt)(distinct vv v)(distinct cc closed)))(check-sat)(pop)
; 16: successful delayed commit strictly advances the version.
(push)(assert commit-old)(assert (not (bvugt after-ver v)))(check-sat)(pop)
; 17: another request with the original snapshot cannot commit after it.
(push)(assert commit-old)(assert (= after-ver v))(check-sat)(pop)
; 18: saturated current state cannot admit even with a fresh version match.
(push)(assert (= vv maxv))(assert (can-admit nn vv cc))(check-sat)(pop)
; Positive controls: five SAT.
(push)(assert admit)(assert (= vv maxv))(check-sat)(pop)
(push)(assert (= v maxv))(assert retire)(check-sat)(pop)
(push)(assert (= v maxv))(assert settle)(assert (= nn zero))(check-sat)(pop)
(push)(assert (= v maxv))(assert close)(check-sat)(pop)
(push)(assert (not changed))(assert commit-old)(check-sat)(pop)

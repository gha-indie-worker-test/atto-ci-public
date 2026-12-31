; Abstract serialized single registration slot with non-wrapping generation
; and per-generation non-wrapping registration version. A delivery also
; consumes the current pending bit. No host timer or scheduler refinement.
(set-logic QF_BV)
(define-sort Id () (_ BitVec 64))
(define-fun maxid () Id #xffffffffffffffff)
(define-fun zero () Id #x0000000000000000)
(define-fun one () Id #x0000000000000001)
(declare-const gen Id)
(declare-const ver Id)
(declare-const pending Bool)
(declare-const closed Bool)
(declare-const op (_ BitVec 3)) ; 0 arm, 1 cancel, 2 deliver, 3 restart, 4 close
(declare-const token-gen Id)
(declare-const token-ver Id)
(define-fun arm () Bool (and (= op #b000) (not closed) (not (= ver maxid))))
(define-fun restart () Bool (and (= op #b011) (not closed) (not (= gen maxid))))
(define-fun deliver () Bool (and (= op #b010) pending (not closed) (= token-gen gen) (= token-ver ver)))
(define-fun ng () Id (ite restart (bvadd gen one) gen))
(define-fun nv () Id (ite restart zero (ite arm (bvadd ver one) ver)))
(define-fun nc () Bool (or closed (= op #b100)))
(define-fun np () Bool (and (not nc) (ite arm true (ite (or restart deliver (= op #b001)) false pending))))
(define-fun inv ((g Id) (v Id) (p Bool) (c Bool)) Bool
  (and (=> c (not p)) (=> p (not (= v zero)))))
; 1 base
(push) (assert (not (inv zero zero false false))) (check-sat) (pop)
(assert (inv gen ver pending closed))
; 2 inductive invariant
(push) (assert (not (inv ng nv np nc))) (check-sat) (pop)
; 3 old generation or version cannot deliver
(push) (assert (and deliver (or (not (= token-gen gen)) (not (= token-ver ver))))) (check-sat) (pop)
; 4 accepted delivery clears pending and cannot be immediately repeated
(push) (assert (and deliver (and np (not nc) (= token-gen ng) (= token-ver nv)))) (check-sat) (pop)
; 5 restart strictly advances generation, retires pending, resets version
(push) (assert (and restart (or (not (bvugt ng gen)) np (not (= nv zero))))) (check-sat) (pop)
; 6 arm strictly advances version and cannot reuse current identity
(push) (assert (and arm (or (not (bvugt nv ver)) (not np)))) (check-sat) (pop)
; 7 cancel and close retire pending
(push) (assert (and (or (= op #b001) (= op #b100)) np)) (check-sat) (pop)
; 8 lexicographic identity never decreases
(push) (assert (or (bvult ng gen) (and (= ng gen) (bvult nv ver)))) (check-sat) (pop)
; 9 closed is absorbing for identity and pending
(push) (assert (and closed (or (not nc) np (not (= ng gen)) (not (= nv ver))))) (check-sat) (pop)
; 10 saturated counters cannot wrap
(push) (assert (or (and (= op #b000) (= ver maxid) (not (= nv ver)))
                   (and (= op #b011) (= gen maxid) (not (= ng gen))))) (check-sat) (pop)
; Mutation witnesses: omit generation, omit version, ignore pending, wrap version
(push) (assert (and (= op #b010) pending (not closed) (= token-ver ver) (not (= token-gen gen)))) (check-sat) (pop)
(push) (assert (and (= op #b010) pending (not closed) (= token-gen gen) (not (= token-ver ver)))) (check-sat) (pop)
(push) (assert (and (= op #b010) (not pending) (not closed) (= token-gen gen) (= token-ver ver))) (check-sat) (pop)
(push) (assert (and (= op #b000) (not closed) (= ver maxid) (= (bvadd ver one) zero))) (check-sat) (pop)

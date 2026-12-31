; Abstract transition for serialized writes to a database-local inventory clock.
; SQL trigger refinement and database restore/clone uniqueness are not proved.
(set-logic QF_BV)
(declare-const clock (_ BitVec 63))
(declare-const old_epoch (_ BitVec 63))
(declare-const old_graph (_ BitVec 256))
(declare-const candidate_graph (_ BitVec 256))
(declare-const exists Bool)
(declare-const valid Bool)
(declare-const commit Bool)
(declare-const db_a (_ BitVec 128))
(declare-const db_b (_ BitVec 128))
(define-fun max_epoch () (_ BitVec 63) (_ bv9223372036854775807 63))
(define-fun one () (_ BitVec 63) (_ bv1 63))
(assert (=> exists (bvule old_epoch clock)))
(define-fun allowed () Bool (and valid commit (bvult clock max_epoch)))
(define-fun next_clock () (_ BitVec 63) (ite allowed (bvadd clock one) clock))
(define-fun next_epoch () (_ BitVec 63) (ite allowed next_clock old_epoch))
(define-fun next_graph () (_ BitVec 256) (ite allowed candidate_graph old_graph))
(define-fun next_exists () Bool (or exists allowed))
(define-fun allowed2 () Bool (and allowed (bvult next_clock max_epoch)))
(define-fun second_epoch () (_ BitVec 63) (bvadd next_clock one))
; Committed write increments global clock and receives a fresh incarnation.
(push)(assert (and allowed (not (bvugt next_clock clock))))(check-sat)(pop)
(push)(assert (and allowed exists (not (bvugt next_epoch old_epoch))))(check-sat)(pop)
; Rejection and rollback preserve all observed state.
(push)(assert (and (not allowed) (or (not (= next_clock clock)) (not (= next_epoch old_epoch)) (not (= next_graph old_graph)) (not (= next_exists exists)))))(check-sat)(pop)
; Exhaustion cannot wrap and cannot change graph/epoch.
(push)(assert (and (= clock max_epoch) allowed))(check-sat)(pop)
; Successful reinsertion after deletion uses a new epoch, not the old one.
(push)(assert (and (not exists) (bvule old_epoch clock) allowed (= next_epoch old_epoch)))(check-sat)(pop)
; Same graph bytes in a committed update are fenced by the new epoch.
(push)(assert (and allowed exists (= candidate_graph old_graph) (= next_epoch old_epoch)))(check-sat)(pop)
; A -> B -> A, two serialized nonwrapping commits, cannot recreate old pin.
(push)(assert (and allowed2 exists (not (= old_graph candidate_graph)) (= second_epoch old_epoch)))(check-sat)(pop)
; Two distinct committed writers cannot allocate the same epoch.
(push)(assert (and allowed2 (= second_epoch next_epoch)))(check-sat)(pop)
; Database-local pins reject an independently initialized different instance.
(push)(assert (and (not (= db_a db_b)) (= (concat db_a old_epoch old_graph) (concat db_b old_epoch old_graph))))(check-sat)(pop)
; Defect controls and nonvacuity: digest-only ABA, wrapping, omission of instance,
; a committed transition and a rollback with distinct candidate bytes.
(push)(assert (and exists allowed2 (not (= candidate_graph old_graph))))(check-sat)(pop)
(push)(assert (= clock max_epoch))(assert (= (bvadd clock one) (_ bv0 63)))(check-sat)(pop)
(push)(assert (not (= db_a db_b)))(assert (= old_epoch next_epoch))(assert (= old_graph next_graph))(check-sat)(pop)
(push)(assert allowed)(check-sat)(pop)
(push)(assert (and exists valid (not commit) (not (= candidate_graph old_graph))))(check-sat)(pop)

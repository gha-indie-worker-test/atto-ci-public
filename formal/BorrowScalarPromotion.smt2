; Closed single-read scalar promotion model. This is not a compiler refinement.
; A caller read is promoted across at most one intervening scalar store.
; Observations: trap flag, returned scalar when nontrapping, final memory.
(set-logic QF_AUFBV)
(declare-const mem (Array (_ BitVec 64) (_ BitVec 32)))
(declare-const entryAddr (_ BitVec 64))
(declare-const readAddr (_ BitVec 64))
(declare-const writeAddr (_ BitVec 64))
(declare-const writeVal (_ BitVec 32))
(declare-const entryValid Bool)
(declare-const readValid Bool)
(declare-const writes Bool)
(define-fun after () (Array (_ BitVec 64) (_ BitVec 32))
  (ite writes (store mem writeAddr writeVal) mem))
(define-fun originalTrap () Bool (not readValid))
(define-fun promotedTrap () Bool (not entryValid))
(define-fun originalMemory () (Array (_ BitVec 64) (_ BitVec 32)) after)
(define-fun promotedMemory () (Array (_ BitVec 64) (_ BitVec 32))
  (ite promotedTrap mem after))
(define-fun originalValue () (_ BitVec 32) (select after readAddr))
(define-fun promotedValue () (_ BitVec 32) (select mem entryAddr))
(define-fun stable () Bool (= entryAddr readAddr))
(define-fun disjoint () Bool (or (not writes) (distinct writeAddr entryAddr)))
(define-fun valid () Bool (and entryValid readValid))
(define-fun same () Bool (and (= originalTrap promotedTrap)
  (= originalMemory promotedMemory)
  (or originalTrap (= originalValue promotedValue))))
; Guarded promotion preserves all modeled observations.
(push)(assert stable)(assert disjoint)(assert valid)(assert (not same))(check-sat)(pop)
; Positive: a disjoint write need not prevent promotion.
(push)(assert stable)(assert disjoint)(assert valid)(assert writes)(assert same)(check-sat)(pop)
; Mutation: ignoring overlap allows stale promoted value.
(push)(assert stable)(assert valid)(assert (not disjoint))(assert (not same))(check-sat)(pop)
; Mutation: ignoring stable physical address allows wrong value.
(push)(assert disjoint)(assert valid)(assert (not stable))(assert (not same))(check-sat)(pop)
; Mutation: speculation before validation can introduce a trap.
(push)(assert stable)(assert disjoint)(assert (not entryValid))(assert readValid)(assert (not same))(check-sat)(pop)
; Mutation: stale borrow after invalidation can erase a trap.
(push)(assert stable)(assert disjoint)(assert entryValid)(assert (not readValid))(assert (not same))(check-sat)(pop)
; Mutation: moving a trapping read before a store can erase the store.
(push)(assert stable)(assert disjoint)(assert writes)(assert (not entryValid))(assert (not readValid))
(assert (distinct originalMemory promotedMemory))(check-sat)(pop)

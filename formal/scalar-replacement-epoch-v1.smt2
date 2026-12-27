; Conditional normal-flow single-slot replacement/loop-edge proof.
; R may-read set, D zero or one destination bit, A/B successor demands.
; Old live set is exactly R union (A union B minus D).
; Values are trivial, and computation finishes before retirement.
(set-logic QF_BV)
(declare-const R (_ BitVec 32))
(declare-const D (_ BitVec 32))
(declare-const A (_ BitVec 32))
(declare-const B (_ BitVec 32))
(declare-const chooseA Bool)
(define-fun subset ((x (_ BitVec 32)) (y (_ BitVec 32))) Bool
 (= (bvand x (bvnot y)) (_ bv0 32)))
(define-fun need () (_ BitVec 32) (bvor A B))
(define-fun L () (_ BitVec 32) (bvor R (bvand need (bvnot D))))
(define-fun retain () (_ BitVec 32) (bvand L need (bvnot D)))
(define-fun retire () (_ BitVec 32) (bvand L (bvnot retain)))
(define-fun fresh () (_ BitVec 32) (bvor retain D))
(define-fun selected () (_ BitVec 32) (ite chooseA A B))
(define-fun edgeDrop () (_ BitVec 32) (bvand fresh (bvnot selected)))
(define-fun next () (_ BitVec 32) (bvand fresh selected))
(assert (= (bvand D (bvsub D (_ bv1 32))) (_ bv0 32)))
; The old epoch of a destination that is read is retired before begin.
(push)
(assert (distinct (bvand L D) (bvand retire D)))
(check-sat)
(pop)
; Fresh begin cannot overlap its previous epoch.
(push)
(assert (distinct (bvand retain D) (_ bv0 32)))
(check-sat)
(pop)
; All old cells partition into retired or retained, disjointly.
(push)
(assert (or (distinct (bvor retain retire) L) (distinct (bvand retain retire) (_ bv0 32))))
(check-sat)
(pop)
; Union successor demands survive the replacement.
(push)
(assert (not (subset need fresh)))
(check-sat)
(pop)
; Every chosen edge restores exactly its demanded entry state.
(push)
(assert (distinct next selected))
(check-sat)
(pop)
; No retained old cell is spuriously retired at a selected demand.
(push)
(assert (distinct (bvand edgeDrop selected) (_ bv0 32)))
(check-sat)
(pop)
; For non-destination cells, the two retirement stages are disjoint.
(push)
(assert (distinct (bvand retire edgeDrop (bvnot D)) (_ bv0 32)))
(check-sat)
(pop)
; Empty terminal demand retires all cells, including unused fresh result.
(push)
(assert (= need (_ bv0 32)))
(assert (distinct (bvand fresh (bvnot edgeDrop)) (_ bv0 32)))
(check-sat)
(pop)
; Mutant 1: retain old destination when demanded after assignment.
(push)
(assert (distinct (bvand L need D) (_ bv0 32)))
(check-sat)
(pop)
; Mutant 2: skip begin, losing a demanded replacement.
(push)
(assert (not (subset selected retain)))
(check-sat)
(pop)
; Mutant 3: retire before reading old value.
(push)
(assert (not (subset R retain)))
(check-sat)
(pop)
; Mutant 4: skip per-edge retirement.
(push)
(assert (distinct fresh selected))
(check-sat)
(pop)

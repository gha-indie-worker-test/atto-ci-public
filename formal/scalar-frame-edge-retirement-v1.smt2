; Conditional local-liveness extraction for single-definition trivial scalar cells.
; L = initialized live cells on entry; R = statement may-reads; D = fresh
; single destination (or empty for a branch/return); A,B = successor demands.
; All sets are exact 32-bit bitsets. This is an edge-step proof, not MIR extraction.
(set-logic QF_BV)
(declare-const L (_ BitVec 32))
(declare-const R (_ BitVec 32))
(declare-const D (_ BitVec 32))
(declare-const A (_ BitVec 32))
(declare-const B (_ BitVec 32))
(declare-const takeA Bool)
(define-fun subset ((a (_ BitVec 32)) (b (_ BitVec 32))) Bool
 (= (bvand a (bvnot b)) (_ bv0 32)))
(define-fun need () (_ BitVec 32) (bvor A B))
(define-fun selected () (_ BitVec 32) (ite takeA A B))
(define-fun retain () (_ BitVec 32) (bvand L need))
(define-fun afterBegin () (_ BitVec 32) (bvor retain D))
(define-fun next () (_ BitVec 32) (bvand afterBegin selected))
(define-fun retiredBefore () (_ BitVec 32) (bvand L (bvnot need)))
(define-fun retiredEdge () (_ BitVec 32) (bvand afterBegin (bvnot selected)))
(assert (and (subset R L)
             (= (bvand D L) (_ bv0 32))
             (= (bvand D (bvsub D (_ bv1 32))) (_ bv0 32))
             (subset need (bvor L D))))
; 1. Every read has initialized storage.
(push)
(assert (not (subset R L)))
(check-sat)
(pop)
; 2. Old cells retired before definition cannot be needed by either successor.
(push)
(assert (distinct (bvand retiredBefore need) (_ bv0 32)))
(check-sat)
(pop)
; 3. Destination can begin after retirement, without double initialization.
(push)
(assert (distinct (bvand retain D) (_ bv0 32)))
(check-sat)
(pop)
; 4. Common state contains all branch demands.
(push)
(assert (not (subset need afterBegin)))
(check-sat)
(pop)
; 5. Edge-specific retirement leaves precisely the selected demand.
(push)
(assert (distinct next selected))
(check-sat)
(pop)
; 6. Retired old cells are never retired a second time at the edge.
(push)
(assert (distinct (bvand retiredBefore retiredEdge) (_ bv0 32)))
(check-sat)
(pop)
; 7. No demanded value is dropped on the selected edge.
(push)
(assert (distinct (bvand retiredEdge selected) (_ bv0 32)))
(check-sat)
(pop)
; 8. A terminal with no successor demand retires all initialized cells.
(push)
(assert (= need (_ bv0 32)))
(assert (distinct next (_ bv0 32)))
(check-sat)
(pop)
; Mutation 1. Retire using intersection instead of union before selecting edge.
(push)
(assert (distinct (bvand (bvor (bvand L (bvand A B)) D) selected) selected))
(check-sat)
(pop)
; Mutation 2. Skip the fresh destination begin.
(push)
(assert (distinct (bvand retain selected) selected))
(check-sat)
(pop)
; Mutation 3. Retire before reading a last-use operand.
(push)
(assert (not (subset R retain)))
(check-sat)
(pop)
; Mutation 4. Omit edge retirement, preserving an unwanted live cell.
(push)
(assert (distinct afterBegin selected))
(check-sat)
(pop)

; Unsigned 64-bit checked, nonwrapping scalar-leaf sum.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const cap (_ BitVec 64))
(define-fun sum () (_ BitVec 64) (bvadd a b))
(define-fun wide () (_ BitVec 65) (bvadd ((_ zero_extend 1) a) ((_ zero_extend 1) b)))
(define-fun admit () Bool (and (bvuge sum a) (bvule sum cap)))
(define-fun oracle () Bool (bvule wide ((_ zero_extend 1) cap)))
; checked predicate equals widened mathematical oracle
(push)(assert (xor admit oracle))(check-sat)(pop)
; no wrap on accepted sum
(push)(assert (and admit (distinct ((_ zero_extend 1) sum) wide)))(check-sat)(pop)
; monotonic in both children, even repeated child IDs
(push)(assert (and admit (or (bvult sum a) (bvult sum b))))(check-sat)(pop)
; exactly-at-budget admitted if mathematical sum fits
(push)(assert (and (= wide ((_ zero_extend 1) cap)) (not admit)))(check-sat)(pop)
; omitted overflow guard and exclusive-budget mutants reachable
(push)(assert (and (bvule sum cap) (not oracle)))(check-sat)(pop)
(push)(assert (and admit (= sum cap)))(check-sat)(pop)

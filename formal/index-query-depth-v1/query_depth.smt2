; A verified child height is the longest path length in vertices.
; Prefix is the count of active ancestors. Abstract induction step only.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const prefix Int)
(declare-const h1 Int)
(declare-const h2 Int)
(assert (and (> cap 0) (>= prefix 0) (> h1 0) (> h2 0)))
(define-fun h () Int (+ 1 (ite (>= h1 h2) h1 h2)))
(define-fun cached () Bool (<= (+ prefix h) cap))
(define-fun expanded () Bool (and (< prefix cap) (<= (+ prefix 1 h1) cap) (<= (+ prefix 1 h2) cap)))
; A binary parent is admitted exactly when all child paths are admitted.
(push)
(assert (distinct cached expanded))
(check-sat)
(pop)
; Reordering children cannot alter the bound.
(push)
(assert (distinct h (+ 1 (ite (>= h2 h1) h2 h1))))
(check-sat)
(pop)
; A leaf has height 1, so exact boundary is included.
(push)
(assert (distinct (<= (+ prefix 1) cap) (< prefix cap)))
(check-sat)
(pop)
; Mutant: treat a warm suffix as a single vertex.
(push)
(assert (<= (+ prefix 1) cap))
(assert (not cached))
(check-sat)
(pop)
; Mutant: use minimum instead of maximum child height.
(push)
(assert (<= (+ prefix 1 (ite (<= h1 h2) h1 h2)) cap))
(assert (not cached))
(check-sat)
(pop)
; Mutant: retain a previous height merely because the value fingerprint agrees.
; Fingerprint equality is intentionally unconstrained by graph height.
(declare-const old_height Int)
(declare-const same_value Bool)
(assert (> old_height 0))
(push)
(assert same_value)
(assert (<= (+ prefix old_height) cap))
(assert (not cached))
(check-sat)
(pop)

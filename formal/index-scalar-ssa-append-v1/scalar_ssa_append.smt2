; Abstract straight-line SSA append invariant (not compiler refinement).
; Parameters have IDs [0,p). Each emitted non-parameter operation receives
; the next ID. A previously checked source-node mapping may alias a parameter
; it cannot name a future definition. Assumes sequential host projection.
(set-logic QF_LIA)
(declare-const p Int)
(declare-const next Int)
(declare-const a Int)
(declare-const b Int)
(declare-const old Int)
(declare-const formal Int)
(declare-const prior_fresh Int)
(assert (and (<= 0 p) (<= p next) (<= next 4096)))
; 1. One append preserves all earlier IDs and the fresh ID is in bounds.
(push)
(assert (< next 4096))
(assert (and (<= 0 old) (< old next)))
(assert (not (and (< old (+ next 1)) (< next (+ next 1)) (<= (+ next 1) 4096))))
(check-sat)
(pop)
; 2. Fresh definition cannot alias any existing definition.
(push)
(assert (and (<= 0 old) (< old next)))
(assert (= old next))
(check-sat)
(pop)
; 3. Reusing a formal parameter does not require a new definition.
(push)
(assert (and (<= 0 formal) (< formal p)))
(assert (not (and (<= 0 formal) (< formal next))))
(check-sat)
(pop)
; 4. Both valid ordered operands precede the new operation ID.
(push)
(assert (and (<= 0 a) (< a next) (<= 0 b) (< b next)))
(assert (or (>= a next) (>= b next)))
(check-sat)
(pop)
; 5. Consecutive emitted operation IDs are strictly increasing even after
; intervening source nodes that reuse parameter IDs.
(push)
(assert (and (<= p prior_fresh) (< prior_fresh next)))
(assert (>= prior_fresh next))
(check-sat)
(pop)
; Mutant witnesses: accepting <= next admits a self-use; skipping the
; pre-append capacity check exceeds the budget; swapping unequal operands
; changes the ordered pair even though its unordered membership is intact.
(push)
(assert (and (<= 0 a) (<= a next) (= a next)))
(check-sat)
(pop)
(push)
(assert (= next 4096))
(assert (> (+ next 1) 4096))
(check-sat)
(pop)
(push)
(assert (and (<= 0 a) (< a next) (<= 0 b) (< b next) (distinct a b)))
(check-sat)
(pop)

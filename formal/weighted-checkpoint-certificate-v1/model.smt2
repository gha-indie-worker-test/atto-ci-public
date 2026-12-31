; Local inductive certificate for bounded committed work between checkpoints.
; Assumes complete CFG, sound positive work costs, and real checkpoint at exit.
; Does not establish machine-code costs, recursion/FFI bounds or scheduling liveness.
(set-logic QF_LIA)
(declare-const B Int)
(declare-const a Int)
(declare-const ru Int)
(declare-const rv Int)
(declare-const cu Int)
(declare-const cv Int)
(assert (and (> B 0) (<= 0 a) (<= 0 ru) (<= 0 rv) (> cu 0) (> cv 0)))
; A certified block entry bounds its exit work, including a checkpoint block.
(push) (assert (<= a ru)) (assert (<= (+ ru cu) B)) (assert (> (+ a cu) B)) (check-sat) (pop)
; An uncut edge preserves the entry invariant.
(push) (assert (<= a ru)) (assert (<= (+ ru cu) rv)) (assert (> (+ a cu) rv)) (check-sat) (pop)
; A real checkpoint resets work to zero, satisfying any nonnegative successor bound.
(push) (assert (> 0 rv)) (check-sat) (pop)
; Each uncut positive-cost edge strictly increases the certificate rank.
(push) (assert (<= (+ ru cu) rv)) (assert (<= rv ru)) (check-sat) (pop)
; A two-edge uncut cycle cannot satisfy the local constraints.
(push) (assert (<= (+ ru cu) rv)) (assert (<= (+ rv cv) ru)) (check-sat) (pop)
; Mutation witnesses: omit the edge inequality, omit terminal-block cost,
; allow a zero-cost self cycle, or incorrectly reset without a checkpoint.
(push) (assert (<= a ru)) (assert (<= (+ ru cu) B)) (assert (> (+ a cu) rv)) (check-sat) (pop)
(push) (assert (<= a ru)) (assert (<= ru B)) (assert (> (+ a cu) B)) (check-sat) (pop)
(push) (declare-const zero Int) (assert (= zero 0)) (assert (<= (+ ru zero) ru)) (check-sat) (pop)
(push) (assert (<= a ru)) (assert (<= (+ ru cu) B)) (assert (= rv 0)) (assert (> (+ a cu) rv)) (check-sat) (pop)
; Nonvacuity: exact-bound noncheckpoint followed by checkpoint.
(push) (assert (= B 3)) (assert (= ru 0)) (assert (= cu 2)) (assert (= rv 2)) (assert (= cv 1)) (assert (<= (+ ru cu) rv)) (assert (= (+ rv cv) B)) (check-sat) (pop)

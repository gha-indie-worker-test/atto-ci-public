; Reference induction over one arbitrary storage name and one requirement stream.
; Atomic exact-key insert, immutable authenticated input, and a per-requirement
; validity predicate (identity, ownership, unique name, exact initialized slot)
; are assumptions. This does not prove hash-table implementation or runtime authority.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const hits Int)
(declare-const index Int)
(declare-const live Bool)
(declare-const hit Bool)
(declare-const otherDuplicate Bool)
(define-fun mapInv ((n Int) (h Int) (i Int) (ok Bool)) Bool
  (and (<= 0 h) (<= h n) (= (= i (- 1)) (= h 0))
       (=> (> h 0) (and (<= 0 i) (< i n))) (=> ok (<= h 1))))
(define-fun h2 () Int (+ hits (ite hit 1 0)))
(define-fun i2 () Int (ite (and hit (= hits 0)) n index))
(define-fun l2 () Bool (and live (not (and hit (> hits 0))) (not otherDuplicate)))
; Empty and arbitrary next storage slot.
(push) (assert (not (mapInv 0 0 (- 1) true))) (check-sat) (pop)
(push) (assert (mapInv n hits index live)) (assert (not (mapInv (+ n 1) h2 i2 l2))) (check-sat) (pop)
; Accepted lookup cannot be ambiguous or out of range.
(push) (assert (mapInv n hits index live)) (assert live) (assert (> hits 1)) (check-sat) (pop)
(push) (assert (mapInv n hits index live)) (assert live) (assert (>= index 0)) (assert (or (not (= hits 1)) (>= index n))) (check-sat) (pop)
(push) (assert (mapInv n hits index live)) (assert (> hits 0)) (assert (not (= i2 index))) (check-sat) (pop)
(declare-const r Int)
(declare-const bad Int)
(declare-const proofs Int)
(declare-const valid Bool)
(declare-const good Bool)
(declare-const schemaDone Bool)
(declare-const reqDone Bool)
(define-fun reqInv ((r Int) (b Int) (p Int) (ok Bool)) Bool
  (and (<= 0 b) (<= b r) (<= 0 p) (<= p (- r b)) (= ok (= b 0)) (=> ok (= p r))))
(define-fun b2 () Int (+ bad (ite good 0 1)))
(define-fun p2 () Int (+ proofs (ite (and valid good) 1 0)))
(define-fun v2 () Bool (and valid good))
(define-fun publish () Bool (and schemaDone live reqDone valid (> r 0)))
; Empty and arbitrary next requirement, no accumulation after denial.
(push) (assert (not (reqInv 0 0 0 true))) (check-sat) (pop)
(push) (assert (reqInv r bad proofs valid)) (assert (not (reqInv (+ r 1) b2 p2 v2))) (check-sat) (pop)
(push) (assert (not valid)) (assert (not (= p2 proofs))) (check-sat) (pop)
; Publication requires complete nonempty proof coverage and schema admission.
(push) (assert (reqInv r bad proofs valid)) (assert publish) (assert (or (not (= proofs r)) (> bad 0))) (check-sat) (pop)
(push) (assert publish) (assert (or (not schemaDone) (not reqDone) (not live) (<= r 0))) (check-sat) (pop)
; Nonvacuity and mutants: duplicate storage, resurrected denial, early publish,
; and incrementing a proof counter after failure.
(push) (assert (mapInv n hits index live)) (assert (reqInv r bad proofs valid)) (assert (> n 1000000)) (assert (> r 1000000)) (assert (= hits 1)) (assert publish) (check-sat) (pop)
(push) (assert (mapInv n hits index live)) (assert live) (assert (= hits 1)) (assert hit) (assert (not (mapInv (+ n 1) h2 n live))) (check-sat) (pop)
(push) (assert (reqInv r bad proofs valid)) (assert (> bad 0)) (assert good) (assert (not (reqInv (+ r 1) b2 p2 good))) (check-sat) (pop)
(push) (assert schemaDone) (assert live) (assert valid) (assert (> r 0)) (assert (not reqDone)) (check-sat) (pop)
(push) (assert (reqInv r bad proofs valid)) (assert (not valid)) (assert good) (assert (not (= (+ proofs 1) proofs))) (check-sat) (pop)

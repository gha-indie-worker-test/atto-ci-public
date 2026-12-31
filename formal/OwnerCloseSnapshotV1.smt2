; Serialized lock/atomic boundary model, not a C++ memory-model proof.
(set-logic QF_LIA)
(declare-const attached Bool)
(declare-const sealed Bool)
(declare-const snapshots Int)
(declare-const pins Int)
(declare-const op Int)
; 0 snapshot, 1 issue from snapshot, 2 release snapshot, 3 seal,
; 4 detach, 5 release pin. Each issue consumes a retained snapshot.
(define-fun inv ((a Bool)(s Bool)(n Int)(p Int)) Bool
 (and (>= n 0) (>= p 0) (or a s)))
(assert (inv attached sealed snapshots pins))
(define-fun enabled () Bool
 (or (and (= op 0) attached)
     (and (= op 1) (> snapshots 0) (not sealed))
     (and (= op 2) (> snapshots 0))
     (and (= op 3) attached)
     (and (= op 4) attached sealed)
     (and (= op 5) (> pins 0))))
(define-fun an () Bool (and attached (not (= op 4))))
(define-fun sn () Bool (or sealed (= op 3)))
(define-fun nn () Int (+ snapshots (ite (= op 0) 1 (ite (or (= op 1) (= op 2)) (- 1) 0))))
(define-fun pn () Int (+ pins (ite (= op 1) 1 (ite (= op 5) (- 1) 0))))
(define-fun alive ((a Bool)(n Int)(p Int)) Bool (or a (> n 0) (> p 0)))
; Inductive representation and nonnegative reference counts.
(push) (assert enabled) (assert (not (inv an sn nn pn))) (check-sat) (pop)
; Sealing is monotone.
(push) (assert enabled) (assert sealed) (assert (not sn)) (check-sat) (pop)
; Snapshot acquisition after detachment is impossible.
(push) (assert enabled) (assert (not attached)) (assert (= op 0)) (check-sat) (pop)
; A previously retained snapshot cannot issue after sealing.
(push) (assert enabled) (assert sealed) (assert (= op 1)) (check-sat) (pop)
; Detachment cannot precede sealing.
(push) (assert enabled) (assert (= op 4)) (assert (not sealed)) (check-sat) (pop)
; Closing does not consume outstanding pin or snapshot references.
(push) (assert enabled) (assert (or (= op 3) (= op 4))) (assert (or (not (= pn pins)) (not (= nn snapshots)))) (check-sat) (pop)
; Existing lease pins keep backing alive through close.
(push) (assert enabled) (assert (> pins 0)) (assert (not (= op 5))) (assert (not (alive an nn pn))) (check-sat) (pop)
; Snapshot-to-lease issuance cannot lose the last backing reference.
(push) (assert enabled) (assert (= op 1)) (assert (not (alive an nn pn))) (check-sat) (pop)
; Witness: detached, sealed owner with outstanding pin is valid.
(push) (assert attached) (assert sealed) (assert (> pins 0)) (assert (= op 4)) (assert enabled) (assert (alive an nn pn)) (check-sat) (pop)
; Mutant: detaching an unsealed owner violates representation.
(push) (assert attached) (assert (not sealed)) (assert (not (inv false sealed snapshots pins))) (check-sat) (pop)
; Mutant: permit issue from stale snapshot despite seal.
(push) (assert sealed) (assert (> snapshots 0)) (assert (= op 1)) (assert (not enabled)) (check-sat) (pop)
; Mutant: discarding pins on detach frees backing prematurely.
(push) (assert attached) (assert sealed) (assert (= snapshots 0)) (assert (> pins 0)) (assert (not (alive false 0 0))) (check-sat) (pop)

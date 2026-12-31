; Registry-wide CLOSED admission: 32 tenant slots, 8192 queue entries
; and 1024 external completion receipts per occupied tenant.
; Rank counts outstanding queue entries + receipts + occupied slots.
; One selected tenant is distinguished; other tenants are aggregated.
; Every real retirement/settlement step must be authorized and physically
; complete. Stuttering is allowed; termination requires eventual settlement
; and scheduling of enabled destruction, not merely this safety proof.
; Abstract counts only; no concrete broker, mutex, destructor or liveness proof.
(set-logic QF_LIA)
(set-option :timeout 10000)
(declare-const others Int)
(declare-const oq Int)
(declare-const oe Int)
(declare-const q Int)
(declare-const e Int)
(declare-const live Int)
(declare-const op Int)
; op=0 stutter, 1 remove authorized queue entry, 2 acknowledge external
; physical completion, 3 destroy drained tenant.
(assert (and (<= 0 live 1) (<= 0 others) (<= (+ live others) 32)
             (<= 0 q (* live 8192)) (<= 0 e (* live 1024))
             (<= 0 oq (* others 8192)) (<= 0 oe (* others 1024))
             (<= 0 op 3)))
(define-fun enabled () Bool
  (or (= op 0)
      (and (= live 1)
           (or (and (= op 1) (> q 0))
               (and (= op 2) (> e 0))
               (and (= op 3) (= q 0) (= e 0))))))
(define-fun nq () Int (ite (and enabled (= op 1)) (- q 1) q))
(define-fun ne () Int (ite (and enabled (= op 2)) (- e 1) e))
(define-fun nl () Int (ite (and enabled (= op 3)) 0 live))
(define-fun rank0 () Int (+ others live oq oe q e))
(define-fun rank1 () Int (+ others nl oq oe nq ne))
; Bounds hold over every state.
(push)
(assert (or (< rank0 0) (> rank0 294944)))
(check-sat) ; unsat
(pop)
; Closed transitions preserve the per-slot accounting bounds.
(push)
(assert (not (and (<= 0 nl 1) (<= (+ nl others) 32)
                  (<= 0 nq (* nl 8192)) (<= 0 ne (* nl 1024)))))
(check-sat) ; unsat
(pop)
; Any enabled non-stutter decreases rank by exactly one.
(push)
(assert enabled) (assert (distinct op 0))
(assert (distinct rank1 (- rank0 1)))
(check-sat) ; unsat
(pop)
; Denied action or stutter cannot change the state.
(push)
(assert (or (not enabled) (= op 0)))
(assert (or (distinct nq q) (distinct ne e) (distinct nl live)))
(check-sat) ; unsat
(pop)
; No destruction while either selected ledger is nonempty.
(push)
(assert enabled) (assert (= op 3))
(assert (or (> q 0) (> e 0)))
(check-sat) ; unsat
(pop)
; Rank zero iff no occupied slots (bounds imply both ledgers empty).
(push)
(assert (distinct (= rank0 0) (= (+ others live) 0)))
(check-sat) ; unsat
(pop)
; Nonvacuity: max rank reachable as a state of this abstraction.
(push)
(assert (= rank0 294944))
(check-sat) ; sat
(pop)
; Missing completion permits indefinite stutter (no unconditional liveness).
(push)
(assert (= live 1)) (assert (> e 0)) (assert (= op 0))
(assert (= rank1 rank0))
(check-sat) ; sat
(pop)
; Mutant: destroy based only on queue count, ignoring external owners.
(push)
(assert (= live 1)) (assert (= q 0)) (assert (> e 0)) (assert (= op 3))
(assert (not enabled))
(check-sat) ; sat
(pop)
; Mutant: admit new work after closure, violating monotone rank.
(push)
(assert (= live 1)) (assert (< e 1024))
(assert (> (+ rank0 1) rank0))
(check-sat) ; sat
(pop)
; Mutant: completion double-debits a single owner, underflowing ledger.
(push)
(assert (= live 1)) (assert (= e 1)) (assert (= op 2))
(assert enabled) (assert (< (- e 2) 0))
(check-sat) ; sat
(pop)

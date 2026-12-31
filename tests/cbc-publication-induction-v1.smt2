; Run z3 tests/cbc-publication-induction-v1.smt2
; Expected: unsat unsat sat sat sat sat sat.
; One reusable actor slot. Phase 0 builds, 1 serves, 2 cleans up, 3 is closed.
; An atomic transition either retains the current linear registration permit,
; settles it at cleanup, or issues the next one on restart. The session epoch
; is a mathematical integer. Finite implementations must prevent wrap/reuse.
(set-logic QF_LIA)
(declare-const phase Int)
(declare-const epoch Int)
(declare-const settled Int)
(declare-const revision Int)
(declare-const proof Int)
(declare-const port Int)
(declare-const user Bool)
(declare-const grant Bool)
(declare-const caller Int)
(declare-const scoped Bool)
(declare-const input Int)
(declare-const event Int)
(define-fun valid ((p Int)) Bool (and (> p 0) (<= p 65535)))
(define-fun inv ((s Int) (e Int) (d Int) (r Int) (v Int) (p Int) (u Bool) (g Bool)) Bool
  (and (<= 0 s) (<= s 3) (> e 0) (>= d 0)
       (= e (+ d (ite (= s 3) 0 1)))
       (>= r 0) (<= (- 1) v) (<= v r)
       (=> (= v r) (valid p))
       (=> g (= s 0))
       (=> (= s 1) (and u (= v r) (valid p)))))
; Base, including absent evidence.
(push 1)
(assert (not (inv 0 1 0 0 (- 1) 0 false false)))
(check-sat)
(pop 1)
; All mutation, validation, issuance and revocation steps are builder-local.
(define-fun build ((k Int)) Bool (and (= phase 0) (= event k)))
(define-fun publish () Bool (and (build 5) user (= proof revision)
                                  grant scoped (= caller epoch)))
(define-fun abort () Bool (build 6))
(define-fun close () Bool (and (= phase 1) (= event 7)))
(define-fun recover () Bool (and (= phase 2) (= event 8)))
(define-fun restart () Bool (and (= phase 3) (= event 9)))
(define-fun nextPhase () Int
  (ite publish 1 (ite (or abort close) 2 (ite recover 3 (ite restart 0 phase)))))
(define-fun nextEpoch () Int (+ epoch (ite restart 1 0)))
(define-fun nextSettled () Int (+ settled (ite recover 1 0)))
(define-fun nextRevision () Int (+ revision (ite (or restart (build 1)) 1 0)))
(define-fun nextProof () Int (ite (and (build 2) (valid port)) revision proof))
(define-fun nextPort () Int (ite restart 0 (ite (build 1) input port)))
(define-fun nextUser () Bool (and (not restart) (or user (build 0))))
(define-fun nextGrant () Bool
  (and (not (or publish abort (build 4))) (or grant (build 3))))
; Induction step also checks authority on the transition itself.
(assert (inv phase epoch settled revision proof port user grant))
(push 1)
(assert (not (and
  (inv nextPhase nextEpoch nextSettled nextRevision nextProof nextPort nextUser nextGrant)
  (=> (and (= phase 0) (= nextPhase 1)) (and grant scoped (= caller epoch)))
  (=> (= phase 2) (or (= nextPhase 2) (= nextPhase 3))))))
(check-sat)
(pop 1)
; Nonvacuity: publication and restart are possible.
(push 1)
(assert publish)
(check-sat)
(pop 1)
(push 1)
(assert restart)
(check-sat)
(pop 1)
; Mutant: replacing a validated port without advancing its revision.
(push 1)
(assert (and (build 1) (= proof revision) (= input 0)))
(assert (not (inv nextPhase nextEpoch nextSettled revision nextProof nextPort nextUser nextGrant)))
(check-sat)
(pop 1)
; Mutant: remove the epoch guard from admission.
(push 1)
(assert (and (build 5) user grant scoped (= proof revision) (> epoch 1)
             (= caller (- epoch 1)) (not publish)))
(check-sat)
(pop 1)
; Mutant: cleanup releases the slot without settling the outstanding permit.
(push 1)
(assert recover)
(assert (not (inv nextPhase nextEpoch settled nextRevision nextProof nextPort nextUser nextGrant)))
(check-sat)
(pop 1)

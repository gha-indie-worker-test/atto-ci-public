; Serialized trusted physical writer: arbitrary record length and generation.
; Not a refinement proof of any backend, not weak-memory or liveness.
(set-logic QF_LIA)
; receipt: 0 pending, 1 success, 2 failure. active is physical ownership.
(declare-const len Int)
(declare-const offset Int)
(declare-const epoch Int)
(declare-const active Bool)
(declare-const receipt Int)
(declare-const nextOffset Int)
(declare-const nextActive Bool)
(declare-const nextReceipt Int)
(declare-const nextEpoch Int)
(declare-const ticket Int)
(declare-const n Int)
(declare-const op Int)
; 0=partial progress, 1=physical failure, 2=logical revoke,
; 3=bind next epoch, 4=stale/no-op. Inactive is retired or not submitted.
(define-fun invariant ((l Int)(o Int)(e Int)(a Bool)(r Int)) Bool
 (and (>= l 0) (>= o 0) (<= o l) (>= e 1)
      (<= 0 r) (<= r 2)
      (=> (= r 0) a)
      (=> a (< o l))
      (=> (= r 1) (and (not a) (= o l)))))
(assert (invariant len offset epoch active receipt))
; Each physical callback must authenticate the epoch. Revoke does not release
; ownership. Bind is permitted only after physical retirement.
(define-fun progress () Bool
 (and (= op 0) active (= ticket epoch) (> n 0) (<= n (- len offset))
      (= nextOffset (+ offset n)) (= nextActive (< nextOffset len))
      (= nextReceipt (ite (= receipt 2) 2 (ite nextActive 0 1))) (= nextEpoch epoch)))
(define-fun physicalError () Bool
 (and (= op 1) active (= ticket epoch) (= nextOffset offset)
      (not nextActive) (= nextReceipt 2) (= nextEpoch epoch)))
(define-fun revoke () Bool
 (and (= op 2) (= nextOffset offset) (= nextActive active)
      (= nextReceipt (ite (= receipt 0) 2 receipt)) (= nextEpoch epoch)))
; Keep prior length only as the bound on a new record. A fresh physical
; admission is a new generation with positive length and zero prefix.
(define-fun bind () Bool
 (and (= op 3) (not active) (> len 0) (= nextOffset 0)
      nextActive (= nextReceipt 0) (= nextEpoch (+ epoch 1))))
(define-fun stale () Bool
 (and (= op 4) (not (= ticket epoch))
      (= nextOffset offset) (= nextActive active)
      (= nextReceipt receipt) (= nextEpoch epoch)))
(assert (or progress physicalError revoke bind stale))
(push)
(assert (not (invariant len nextOffset nextEpoch nextActive nextReceipt)))
(check-sat) ; unsat: inductive invariant
(pop)
(push)
(assert (and (= nextEpoch epoch) (= receipt 2) (not (= nextReceipt 2))))
(check-sat) ; unsat: sticky failure within generation
(pop)
(push)
(assert (and active (not (= nextEpoch epoch))))
(check-sat) ; unsat: no early reuse
(pop)
(push)
(assert (and (= op 0) (not (= ticket epoch))))
(check-sat) ; unsat: no stale physical progress
(pop)
(push)
(assert (and (= op 0) (or (<= nextOffset offset) (> nextOffset len))))
(check-sat) ; unsat: strict bounded suffix progress
(pop)
(push)
(assert (and (= op 2) active (not nextActive)))
(check-sat) ; unsat: revoke cannot retire physical ownership
(pop)
(push)
(assert (and (= op 0) (= receipt 2) (= nextReceipt 1)))
(check-sat) ; unsat: late success impossible
(pop)
; Positive reachability witnesses: these prevent vacuous proofs.
(push)
(assert (and (= op 0) active (= receipt 0) (= offset 0) (= len 5) (= n 2)))
(check-sat) ; sat: short progress
(pop)
(push)
(assert (and (= op 0) active (= receipt 2) (= offset 2) (= len 5) (= n 3)))
(check-sat) ; sat: late physical retirement
(pop)
(push)
(assert (= op 3))
(check-sat) ; sat: reuse after retirement
(pop)
; Counterexample to the mutant that resets the cursor to zero after short write.
(push)
(assert (and (= op 0) (> offset 0)))
(check-sat) ; sat: retransmitting from offset zero would duplicate prefix
(pop)

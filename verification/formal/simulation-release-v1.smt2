; Model of release INDEX admission, not scheduler implementation verification.
; All arithmetic is mathematical integer arithmetic; representability gates
; are explicit. Zero-based oracle cursor n; Java last-published index n-1.
(set-logic QF_LIA)
(set-option :timeout 5000)
(define-fun M () Int 9223372036854775807)
(declare-const n Int)
(declare-const q Int)
(declare-const cap Int)
(assert (and (<= 0 n) (<= n q) (< q M) (<= 1 cap) (<= cap 1024)))
(define-fun countDue () Int (+ (- q n) 1))
(define-fun batch () Int (ite (< countDue cap) countDue cap))
(define-fun nextCatch () Int (+ n batch))
(define-fun nextSkip () Int (+ q 1))
(define-fun omitted () Int (- q n))
; SAT: non-vacuous domain including a backlog larger than the batch.
(push)
(assert (> countDue cap))
(check-sat)
(pop)
; UNSAT: catch-up must make progress and stay bounded and within due set.
(push)
(assert (not (and (<= 1 batch) (<= batch cap) (<= batch countDue)
                  (< n nextCatch) (<= nextCatch nextSkip))))
(check-sat)
(pop)
; UNSAT: conservation of due count across emitted and retained releases.
(push)
(assert (not (= countDue (+ batch (- nextSkip nextCatch)))))
(check-sat)
(pop)
; UNSAT: no duplicate release across successive catch-up batches.
(declare-const i Int)
(push)
(assert (and (<= n i) (< i nextCatch) (<= nextCatch i) (< i nextSkip)))
(check-sat)
(pop)
; UNSAT: skip emits latest due release and accounts for every omitted index.
(push)
(assert (not (and (>= omitted 0) (= (+ omitted 1) countDue)
                  (= nextSkip (+ n omitted 1)))))
(check-sat)
(pop)
; UNSAT: admitted output cursors cannot overflow signed-64 index range.
(push)
(assert (not (and (<= 0 nextCatch M) (<= 0 nextSkip M))))
(check-sat)
(pop)
; SAT: the boundary excluded above really needs a representability check.
(push)
(declare-const boundary Int)
(assert (= boundary M))
(assert (> (+ boundary 1) M))
(check-sat)
(pop)
; Java fixed-phase selection chooses max(last+1, floor(elapsed/period)).
; Prove index agreement with reference for the due branch (n >= 1).
(push)
(assert (>= n 1))
(define-fun javaIndex () Int (ite (> n q) n q))
(assert (not (= javaIndex q)))
(check-sat)
(pop)
; Future release branch: Java waits for n, reference emits no release yet.
; This branch intentionally has independent symbols, not q >= n above.
(declare-const futureN Int)
(declare-const futureQ Int)
(assert (and (<= 1 futureN M) (<= 0 futureQ) (< futureQ futureN)))
(push)
(assert (not (= (ite (> futureN futureQ) futureN futureQ) futureN)))
(check-sat)
(pop)
; SAT: early wait state exists, so the preceding check is not vacuous.
(check-sat)

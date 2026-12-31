; Abstract independent participant stores. Counts partition a fixed, pinned
; roster into pending, durably applied but unacknowledged, and receipted.
; Assumes authenticated exact identity and atomic durable local transitions.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const pending Int)
(declare-const applied Int)
(declare-const receipted Int)
(declare-const phase Int)
(declare-const op Int)
(declare-const exactReceipt Bool)
; 0 undecided, 1 commit, 2 complete, 3 abort
(define-fun inv ((p Int) (a Int) (r Int) (s Int)) Bool
 (and (> n 0) (>= p 0) (>= a 0) (>= r 0) (= n (+ p a r))
 (<= 0 s 3) (=> (or (= s 0) (= s 3)) (= p n))
 (=> (= s 2) (= r n))))
(assert (and (inv pending applied receipted phase) (<= 0 op 6)))
; commit, abort, local apply, authenticated receipt, completion, crash, retry.
(define-fun doApply () Bool (and (= op 2) (= phase 1) (> pending 0)))
(define-fun doReceipt () Bool (and (= op 3) (= phase 1) (> applied 0) exactReceipt))
(define-fun np () Int (- pending (ite doApply 1 0)))
(define-fun na () Int (+ applied (ite doApply 1 0) (- (ite doReceipt 1 0))))
(define-fun nr () Int (+ receipted (ite doReceipt 1 0)))
(define-fun ns () Int
 (ite (and (= op 0) (= phase 0)) 1
 (ite (and (= op 1) (= phase 0)) 3
 (ite (and (= op 4) (= phase 1) (= receipted n)) 2 phase))))
; 1 inductive closure for arbitrary positive roster count
(push)
(assert (not (inv np na nr ns)))
(check-sat)
(pop)
; 2 release after commit only when all effects and receipts durable
(push)
(assert (= ns 2))
(assert (or (> np 0) (> na 0)))
(check-sat)
(pop)
; 3 no unauthenticated receipt progress
(push)
(assert (not exactReceipt))
(assert (distinct nr receipted))
(check-sat)
(pop)
; 4 crash and retry preserve abstract durable state
(push)
(assert (or (= op 5) (= op 6)))
(assert (or (distinct np pending) (distinct na applied) (distinct nr receipted) (distinct ns phase)))
(check-sat)
(pop)
; 5 no applied effect can disappear
(push)
(assert (< (+ na nr) (+ applied receipted)))
(check-sat)
(pop)
; 6 commit cannot abort
(push)
(assert (= phase 1))
(assert (= ns 3))
(check-sat)
(pop)
; 7 feasible complete after all durable receipts
(push)
(assert (= phase 1))
(assert (= op 4))
(assert (= receipted n))
(assert (= ns 2))
(check-sat)
(pop)
; 8 mutant: completion trusts a smaller caller count
(push)
(declare-const supplied Int)
(assert (= phase 1))
(assert (and (> supplied 0) (< supplied n) (= receipted supplied)))
(assert (not (inv pending applied receipted 2)))
(check-sat)
(pop)
; 9 mutant: local effects alone suffice despite missing receipt
(push)
(assert (= phase 1))
(assert (= pending 0))
(assert (> applied 0))
(assert (not (inv pending applied receipted 2)))
(check-sat)
(pop)
; 10 mutant: duplicate receipt increments count without consuming unacked effect
(push)
(assert (= phase 1))
(assert (> receipted 0))
(assert (not (inv pending applied (+ receipted 1) phase)))
(check-sat)
(pop)
; 11 mutant: abort drops already committed effects
(push)
(assert (= phase 1))
(assert (> (+ applied receipted) 0))
(assert (not (inv pending applied receipted 3)))
(check-sat)
(pop)

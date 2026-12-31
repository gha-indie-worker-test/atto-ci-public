; Abstract terminal drain, arbitrary finite capacity. Atomic steps assumed.
; q queued cleanup, r retained releasable credits, f quarantined failed credits.
; No new admission after terminal seal. Not scheduler fairness or runtime proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const q Int)
(declare-const r Int)
(declare-const f Int)
(declare-const done Bool)
(declare-const op Int)
; op 0 dispatch/discard, 1 successful release, 2 quarantine, 3 reclaim, 4 stutter.
(assert (and (> cap 0) (>= q 0) (>= r 0) (>= f 0) (<= (+ q r f) cap)))
(assert (=> done (= (+ q r f) 0)))
(assert (<= 0 op 4))
(define-fun dispatch () Bool (and (not done) (= op 0) (> q 0)))
(define-fun release () Bool (and (not done) (= op 1) (> r 0)))
(define-fun fail () Bool (and (not done) (= op 2) (> r 0)))
(define-fun reclaim () Bool (and (not done) (= op 3) (= (+ q r f) 0)))
(define-fun nq () Int (ite dispatch (- q 1) q))
(define-fun nr () Int (+ r (ite dispatch 1 0) (ite (or release fail) (- 1) 0)))
(define-fun nf () Int (+ f (ite fail 1 0)))
(define-fun nd () Bool (or done reclaim))
(define-fun rank () Int (ite done 0 (+ (* 2 q) r f 1)))
(define-fun next-rank () Int (ite nd 0 (+ (* 2 nq) nr nf 1)))
; Inductiveness of capacity and nonnegativity.
(push) (assert (not (and (>= nq 0) (>= nr 0) (>= nf 0) (<= (+ nq nr nf) cap)))) (check-sat) (pop)
; Reclamation never precedes the last retained credit.
(push) (assert nd) (assert (distinct (+ nq nr nf) 0)) (check-sat) (pop)
; Terminal state remains terminal and completely drained.
(push) (assert done) (assert (not nd)) (check-sat) (pop)
; Rank is nonnegative and never increases.
(push) (assert (< next-rank 0)) (check-sat) (pop)
(push) (assert (> next-rank rank)) (check-sat) (pop)
; Successful dispatch, release, reclaim strictly decrease rank.
(push) (assert (or dispatch release reclaim)) (assert (>= next-rank rank)) (check-sat) (pop)
; Failed release transfers, but does not release, a physical credit.
(push) (assert fail) (assert (or (distinct (+ nq nr nf) (+ q r f)) (distinct next-rank rank))) (check-sat) (pop)
; Quarantine is monotone and excludes reclamation.
(push) (assert (or (< nf f) (and (> f 0) nd))) (check-sat) (pop)
; In a nonterminal, failure-free state there is always a progress action.
(push) (assert (not done)) (assert (= f 0)) (assert (not (or (> q 0) (> r 0) (= (+ q r f) 0)))) (check-sat) (pop)
; Nonvacuity: progress, quarantine, and an unfair nonterminal stutter.
(push) (assert dispatch) (check-sat) (pop)
(push) (assert release) (check-sat) (pop)
(push) (assert reclaim) (check-sat) (pop)
(push) (assert fail) (assert (= next-rank rank)) (check-sat) (pop)
(push) (assert (not done)) (assert (> f 0)) (assert (= q 0)) (assert (= r 0)) (assert (= op 4)) (assert (= rank next-rank)) (check-sat) (pop)

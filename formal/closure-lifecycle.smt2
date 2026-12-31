; Atto closure environment lifecycle -- abstract sequential refinement.
; One slot and at most one authenticated outstanding lease per slot.
; Integers model checked arithmetic; generation/ticket caps are symbolic.
; Does not model physical destructor code, atomics, or full allocator.
(set-logic QF_LIA)
(declare-const B Int) ; arena budget
(declare-const O Int) ; all other live reservations, fixed for this transition
(declare-const M Int) ; nonwrapping generation cap
(declare-const T Int) ; nonwrapping lease ticket cap
(declare-const p Int) (declare-const p2 Int) ; 0 free,1 build,2 live,3 drain
(declare-const w Int) (declare-const w2 Int) ; slot reservation
(declare-const n Int) (declare-const n2 Int) ; number of capture fields
(declare-const k Int) (declare-const k2 Int) ; initialized prefix
(declare-const l Int) (declare-const l2 Int) ; live lease bit
(declare-const g Int) (declare-const g2 Int) ; allocation generation
(declare-const t Int) (declare-const t2 Int) ; last issued lease ticket
(declare-const C Int) (declare-const C2 Int) ; total charged bytes
(declare-const reqW Int) (declare-const reqN Int)
(declare-const a Int) ; action selector
(declare-const tokenG Int) (declare-const tokenT Int)
(declare-const domainOK Bool) ; authenticated actor/incarnation/code authority
(define-fun inv ((p Int) (w Int) (n Int) (k Int) (l Int) (g Int) (t Int) (C Int)) Bool
 (and (<= 0 p) (<= p 3) (<= 0 O) (<= O C) (<= C B)
      (<= 0 g) (<= g M) (<= 0 t) (<= t T)
      (<= 0 n) (<= 0 k) (<= k n) (<= 0 l) (<= l 1)
      (= C (+ O w))
      (=> (= p 0) (and (= w 0) (= n 0) (= k 0) (= l 0)))
      (=> (not (= p 0)) (> w 0))
      (=> (= p 1) (= l 0))
      (=> (= p 2) (= k n))
      (=> (= l 1) (and (or (= p 2) (= p 3)) (= k n) (> t 0)))))
(define-fun same () Bool (and (= p2 p) (= w2 w) (= n2 n) (= k2 k) (= l2 l) (= g2 g) (= t2 t) (= C2 C)))
(define-fun reserve () Bool
 (and (= a 1) (= p 0) (< g M) (> reqW 0) (>= reqN 0) (<= reqW (- B C))
      (= p2 1) (= w2 reqW) (= n2 reqN) (= k2 0) (= l2 0) (= g2 (+ g 1)) (= t2 t) (= C2 (+ C reqW))))
(define-fun init () Bool
 (and (= a 2) (= p 1) (< k n) (= p2 p) (= w2 w) (= n2 n) (= k2 (+ k 1)) (= l2 l) (= g2 g) (= t2 t) (= C2 C)))
(define-fun publish () Bool
 (and (= a 3) (= p 1) (= k n) (= p2 2) (= w2 w) (= n2 n) (= k2 k) (= l2 l) (= g2 g) (= t2 t) (= C2 C)))
(define-fun acquire () Bool
 (and (= a 4) (= p 2) (= l 0) (< t T) domainOK (= tokenG g)
      (= p2 p) (= w2 w) (= n2 n) (= k2 k) (= l2 1) (= g2 g) (= t2 (+ t 1)) (= C2 C)))
(define-fun release () Bool
 (and (= a 5) (= l 1) domainOK (= tokenG g) (= tokenT t)
      (= p2 p) (= w2 w) (= n2 n) (= k2 k) (= l2 0) (= g2 g) (= t2 t) (= C2 C)))
(define-fun drain () Bool
 (and (= a 6) (or (= p 1) (= p 2)) (= p2 3) (= w2 w) (= n2 n) (= k2 k) (= l2 l) (= g2 g) (= t2 t) (= C2 C)))
(define-fun drop-one () Bool
 (and (= a 7) (= p 3) (= l 0) (> k 0) (= p2 p) (= w2 w) (= n2 n) (= k2 (- k 1)) (= l2 l) (= g2 g) (= t2 t) (= C2 C)))
(define-fun reclaim () Bool
 (and (= a 8) (= p 3) (= l 0) (= k 0) (= p2 0) (= w2 0) (= n2 0) (= k2 0) (= l2 0) (= g2 g) (= t2 t) (= C2 (- C w))))
(define-fun step () Bool (or (and (= a 0) same) reserve init publish acquire release drain drop-one reclaim))
(assert (and (>= B 0) (>= M 1) (>= T 1)))
(echo "base-invariant UNSAT")
(push) (assert (= p 0)) (assert (= w 0)) (assert (= n 0)) (assert (= k 0)) (assert (= l 0)) (assert (= g 0)) (assert (= t 0)) (assert (= C O)) (assert (<= 0 O)) (assert (<= O B)) (assert (not (inv p w n k l g t C))) (check-sat) (pop)
(assert (inv p w n k l g t C))
(echo "inductive-invariant UNSAT")
(push) (assert step) (assert (not (inv p2 w2 n2 k2 l2 g2 t2 C2))) (check-sat) (pop)
(echo "nonmonotone-identity UNSAT")
(push) (assert step) (assert (or (< g2 g) (< t2 t))) (check-sat) (pop)
(echo "reuse-without-new-generation UNSAT")
(push) (assert step) (assert (= p 0)) (assert (not (= p2 0))) (assert (<= g2 g)) (check-sat) (pop)
(echo "reclaim-with-live-lease UNSAT")
(push) (assert step) (assert (= l 1)) (assert (= p2 0)) (check-sat) (pop)
(echo "reclaim-with-initialized-fields UNSAT")
(push) (assert step) (assert (> k 0)) (assert (= p2 0)) (check-sat) (pop)
(echo "drop-outside-drain UNSAT")
(push) (assert step) (assert (< k2 k)) (assert (or (not (= p 3)) (not (= l 0)))) (check-sat) (pop)
(echo "partial-publication UNSAT")
(push) (assert publish) (assert (< k n)) (check-sat) (pop)
(echo "stale-release UNSAT")
(push) (assert release) (assert (or (not domainOK) (not (= tokenG g)) (not (= tokenT t)))) (check-sat) (pop)
(echo "generation-exhaustion UNSAT")
(push) (assert reserve) (assert (= g M)) (check-sat) (pop)
(echo "ticket-exhaustion UNSAT")
(push) (assert acquire) (assert (= t T)) (check-sat) (pop)
(echo "refund-before-reclaim UNSAT")
(push) (assert step) (assert (< C2 C)) (assert (not reclaim)) (check-sat) (pop)
(echo "refund-twice UNSAT")
(push) (assert reclaim) (assert (not (= p2 0))) (check-sat) (pop)
; Mutation witnesses show the guards matter; these are not executions of production code.
(echo "mutation-budget-bypass SAT")
(push) (assert (= p 0)) (assert (> reqW (- B C))) (assert (> reqW 0)) (assert (= C2 (+ C reqW))) (assert (> C2 B)) (check-sat) (pop)
(echo "mutation-live-reclaim SAT")
(push) (assert (= p 3)) (assert (= l 1)) (assert (= p2 0)) (assert (= C2 (- C w))) (check-sat) (pop)
(echo "mutation-stale-ticket SAT")
(push) (assert (= l 1)) (assert domainOK) (assert (= tokenG g)) (assert (< tokenT t)) (assert (>= tokenT 0)) (assert (= l2 0)) (check-sat) (pop)
(echo "mutation-generation-wrap SAT")
(push) (assert (= p 0)) (assert (= g M)) (assert (= g2 0)) (assert (< g2 g)) (check-sat) (pop)
(echo "mutation-partial-publish SAT")
(push) (assert (= p 1)) (assert (< k n)) (assert (= p2 2)) (assert (= k2 k)) (assert (= n2 n)) (assert (not (= k2 n2))) (check-sat) (pop)

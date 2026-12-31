; Serialized aggregate reference. Authenticated, exactly-once receipts assumed.
(set-logic QF_LIA)
(declare-const live Bool)
(declare-const sealed Bool)
(declare-const r Int)
(declare-const i Int)
(declare-const q Int)
(declare-const cap Int)
(declare-const op Int)
(declare-const auth Bool)
(declare-const unpublished Bool)
(declare-const stopped Bool)
(define-fun inv ((l Bool)(s Bool)(a Int)(b Int)(c Int)) Bool
 (and (> cap 0) (>= a 0) (>= b 0) (>= c 0) (<= (+ a b c) cap)
      (=> s (and (not l) (= (+ a b c) 0)))))
(assert (inv live sealed r i q))
(define-fun admit () Bool (and (= op 0) live (not sealed) (< (+ r i q) cap)))
(define-fun publish () Bool (and (= op 1) auth (> r 0) (not sealed)))
(define-fun abandon () Bool (and (= op 2) auth unpublished (> r 0) (not sealed)))
(define-fun finish () Bool (and (= op 3) auth stopped (> i 0) (not sealed)))
(define-fun fail () Bool (and (= op 4) auth (> i 0) (not sealed)))
(define-fun recover () Bool (and (= op 5) auth stopped (> q 0) (not sealed)))
(define-fun retire () Bool (and (= op 6) live))
(define-fun seal () Bool (and (= op 7) (not live) (not sealed) (= r 0) (= i 0) (= q 0)))
(define-fun l2 () Bool (and live (not retire)))
(define-fun s2 () Bool (or sealed seal))
(define-fun r2 () Int (+ r (ite admit 1 0) (ite publish (- 1) 0) (ite abandon (- 1) 0)))
(define-fun i2 () Int (+ i (ite publish 1 0) (ite finish (- 1) 0) (ite fail (- 1) 0)))
(define-fun q2 () Int (+ q (ite fail 1 0) (ite recover (- 1) 0)))
(define-fun debt () Int (+ r i q))
(define-fun d2 () Int (+ r2 i2 q2))
; 1 inductive safety
(push)(assert (not (inv l2 s2 r2 i2 q2)))(check-sat)(pop)
; 2 failure must conserve total debt and add quarantine
(push)(assert fail)(assert (or (distinct d2 debt) (distinct q2 (+ q 1))))(check-sat)(pop)
; 3 abandoned reservation needs proof of no publication
(push)(assert (= op 2))(assert (not unpublished))(assert (distinct d2 debt))(check-sat)(pop)
; 4 finishing or recovering needs real physical stop
(push)(assert (or (= op 3) (= op 5)))(assert (not stopped))(assert (distinct d2 debt))(check-sat)(pop)
; 5 stale/unauthenticated receipt is a full-state stutter
(push)(assert (<= 1 op 5))(assert (not auth))(assert (or (distinct r2 r)(distinct i2 i)(distinct q2 q)(distinct l2 live)(distinct s2 sealed)))(check-sat)(pop)
; 6 quarantine cannot be sealed even with no other debt
(push)(assert (> q 0))(assert seal)(check-sat)(pop)
; 7 no admission after close
(push)(assert (not live))(assert admit)(check-sat)(pop)
; 8 capacity cannot be exceeded
(push)(assert (= debt cap))(assert admit)(check-sat)(pop)
; 9 retirement does not discard debt
(push)(assert retire)(assert (distinct d2 debt))(check-sat)(pop)
; 10 seal is absorbing
(push)(assert sealed)(assert (or l2 (not s2) (distinct r2 r)(distinct i2 i)(distinct q2 q)))(check-sat)(pop)
; 11 publication moves obligation, never refunds
(push)(assert publish)(assert (distinct d2 debt))(check-sat)(pop)
; 12 exact accounting for admitted and released work
(push)(assert (distinct d2 (+ debt (ite admit 1 0) (ite abandon (- 1) 0) (ite finish (- 1) 0) (ite recover (- 1) 0))))(check-sat)(pop)
; positive invariant-state controls, not reachability proofs
(push)(assert (not live))(assert publish)(check-sat)(pop)
(push)(assert fail)(assert (= i 1))(assert (= q 0))(check-sat)(pop)
(push)(assert recover)(assert (= q 1))(assert (= r 0))(assert (= i 0))(assert (= d2 0))(check-sat)(pop)
(push)(assert abandon)(check-sat)(pop)
(push)(assert seal)(check-sat)(pop)

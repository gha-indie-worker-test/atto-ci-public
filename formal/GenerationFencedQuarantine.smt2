; Single-slot generation-fenced quarantine reference; serialized transitions.
; owner and receipt fields are authenticated by an external trusted issuer.
; unpublished and stopped are trusted physical evidence, not guest booleans.
(set-logic QF_LIA)
(define-fun bound () Int 18446744073709551615)
(declare-const owner Int)
(declare-const epoch Int)
(declare-const issued Int)
(declare-const ticket Int)
(declare-const phase Int)
(declare-const closing Bool)
(declare-const sealed Bool)
(declare-const op Int)
(declare-const ro Int)
(declare-const re Int)
(declare-const rt Int)
(declare-const unpublished Bool)
(declare-const stopped Bool)
(define-fun inv ((e Int)(u Int)(t Int)(p Int)(c Bool)(s Bool)) Bool
 (and (<= 0 e bound) (<= 0 u bound) (<= 0 p 3)
      (ite (= p 0) (= t 0) (and (> t 0) (<= t u)))
      (=> s (and c (= p 0)))))
(assert (>= owner 0))
(assert (inv epoch issued ticket phase closing sealed))
(define-fun auth () Bool (and (= ro owner) (= re epoch) (= rt ticket)))
(define-fun admit () Bool (and (= op 0) (not closing) (= phase 0) (< issued bound)))
(define-fun publish () Bool (and (= op 1) auth (= phase 1)))
(define-fun abandon () Bool (and (= op 2) auth (= phase 1) unpublished))
(define-fun finish () Bool (and (= op 3) auth (= phase 2) stopped))
(define-fun fail () Bool (and (= op 4) auth (= phase 2)))
(define-fun recover () Bool (and (= op 5) auth (= phase 3) stopped))
(define-fun close () Bool (and (= op 6) (not closing)))
(define-fun seal () Bool (and (= op 7) closing (not sealed) (= phase 0)))
(define-fun restart () Bool (and (= op 8) sealed (< epoch bound)))
(define-fun release () Bool (or abandon finish recover))
(define-fun accepted () Bool (or admit publish release fail close seal restart))
(define-fun e2 () Int (ite restart (+ epoch 1) epoch))
(define-fun u2 () Int (ite restart 0 (ite admit (+ issued 1) issued)))
(define-fun t2 () Int (ite admit (+ issued 1) (ite release 0 ticket)))
(define-fun p2 () Int (ite admit 1 (ite publish 2 (ite fail 3 (ite release 0 phase)))))
(define-fun c2 () Bool (and (not restart) (or closing close)))
(define-fun s2 () Bool (and (not restart) (or sealed seal)))
(define-fun stutter () Bool (and (= e2 epoch) (= u2 issued) (= t2 ticket) (= p2 phase) (= c2 closing) (= s2 sealed)))
; 1 inductive closure
(push)(assert (not (inv e2 u2 t2 p2 c2 s2)))(check-sat)(pop)
; 2-4 stale owner, epoch, ticket must never change any state
(push)(assert (<= 1 op 5))(assert (distinct ro owner))(assert (not stutter))(check-sat)(pop)
(push)(assert (<= 1 op 5))(assert (distinct re epoch))(assert (not stutter))(check-sat)(pop)
(push)(assert (<= 1 op 5))(assert (distinct rt ticket))(assert (not stutter))(check-sat)(pop)
; 5 failed callback retains debt as quarantine
(push)(assert fail)(assert (or (distinct p2 3) (distinct t2 ticket)))(check-sat)(pop)
; 6 no physical settlement without stop evidence
(push)(assert (or (= op 3) (= op 5)))(assert (not stopped))(assert (not stutter))(check-sat)(pop)
; 7 no abandonment after publication or without evidence
(push)(assert (= op 2))(assert (or (distinct phase 1) (not unpublished)))(assert (not stutter))(check-sat)(pop)
; 8 seal never admits live debt
(push)(assert seal)(assert (distinct phase 0))(check-sat)(pop)
; 9 restart cannot wrap
(push)(assert (= epoch bound))(assert restart)(check-sat)(pop)
; 10 restart creates fresh namespace and clears closed state
(push)(assert restart)(assert (or (<= e2 epoch) (distinct u2 0) (distinct t2 0) (distinct p2 0) c2 s2))(check-sat)(pop)
; 11 rejected actions stutter
(push)(assert (not accepted))(assert (not stutter))(check-sat)(pop)
; 12 closed admission denied
(push)(assert closing)(assert admit)(check-sat)(pop)
; 13-17 invariant-state controls, not reachability
(push)(assert publish)(assert closing)(check-sat)(pop)
(push)(assert fail)(assert (= p2 3))(check-sat)(pop)
(push)(assert recover)(assert (= p2 0))(check-sat)(pop)
(push)(assert restart)(check-sat)(pop)
(push)(assert (= op 5))(assert (= phase 3))(assert (= re (- epoch 1)))(assert (= rt ticket))(assert (= ro owner))(assert stopped)(assert stutter)(check-sat)(pop)

; Two distinct immutable tickets, positive charges and authenticated operations.
; A successful refund atomically debits its charge and records its receipt.
; Abstract serialization only: not a concurrency or power-loss proof.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const used Int)
(declare-const ra Bool)
(declare-const rb Bool)
(declare-const authA Bool)
(declare-const authB Bool)
(declare-const faultA Bool)
(declare-const faultB Bool)
(assert (> a 0))
(assert (> b 0))
(define-fun inv ((u Int) (x Bool) (y Bool)) Bool
 (and (>= u 0) (= u (+ (ite x 0 a) (ite y 0 b)))))
(assert (inv used ra rb))
(define-fun applyA () Bool (and authA (not faultA) (not ra)))
(define-fun applyB () Bool (and authB (not faultB) (not rb)))
(define-fun ua () Int (- used (ite applyA a 0)))
(define-fun ub () Int (- used (ite applyB b 0)))
(define-fun na () Bool (or ra applyA))
(define-fun nb () Bool (or rb applyB))
(define-fun ab () Int (- ua (ite applyB b 0)))
(define-fun ba () Int (- ub (ite applyA a 0)))
; Each intermediate and final state conserves outstanding charge.
(push)(assert (not (inv ua na rb)))(check-sat)(pop)
(push)(assert (not (inv ub ra nb)))(check-sat)(pop)
(push)(assert (not (inv ab na nb)))(check-sat)(pop)
; Opposite serialization order produces the same state.
(push)(assert (distinct ab ba))(check-sat)(pop)
; Authentication failure or precommit fault is inert for that ticket.
(push)(assert (or (not authA) faultA))(assert (or (distinct ua used) (distinct na ra)))(check-sat)(pop)
; Retrying A after a successful commit cannot debit again.
(define-fun retryA () Bool (and authA (not faultA) (not na)))
(push)(assert applyA)(assert retryA)(check-sat)(pop)
; Even after both operations, an unrefunded sibling retains its charge.
(push)(assert (not nb))(assert (< ab b))(check-sat)(pop)
; Both first-time refunds can succeed and drain the ledger.
(push)(assert applyA)(assert applyB)(assert (= ab 0))(check-sat)(pop)
; A precommit fault on A cannot prevent B from committing.
(push)(assert faultA)(assert (not ra))(assert applyB)(assert (= ab a))(check-sat)(pop)
; Retrying A with a lost reply while B is outstanding remains possible.
(push)(assert ra)(assert authA)(assert (not faultA))(assert (not rb))(assert (not applyB))(assert (= ab b))(check-sat)(pop)

; Independently authored generic unsigned 64-bit ticket sequence model.
; Zero is an absorbing exhausted state, not a valid ticket. No source dependency.
(set-logic QF_BV)
(declare-const n (_ BitVec 64))
(declare-const t (_ BitVec 64))
(declare-const m (_ BitVec 64))
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun last () (_ BitVec 64) #xffffffffffffffff)
(define-fun can-mint ((x (_ BitVec 64))) Bool (distinct x zero))
(define-fun advance ((x (_ BitVec 64))) (_ BitVec 64)
 (ite (can-mint x) (bvadd x one) zero))
(define-fun issued ((x (_ BitVec 64)) (ticket (_ BitVec 64))) Bool
 (and (distinct ticket zero) (or (= x zero) (bvult ticket x))))
(define-fun later ((a (_ BitVec 64)) (b (_ BitVec 64))) Bool
 (and (can-mint a) (or (= b zero) (bvugt b a))))
; 1. A new ticket has never previously been issued.
(push)(assert (can-mint n))(assert (issued n n))(check-sat)(pop)
; 2. It is issued in the successor state.
(push)(assert (can-mint n))(assert (not (issued (advance n) n)))(check-sat)(pop)
; 3. All prior issued tickets remain issued, including exhaustion.
(push)(assert (issued n t))(assert (not (issued (advance n) t)))(check-sat)(pop)
; 4. Exhaustion is absorbing and denies a mint.
(push)(assert (= n zero))(assert (or (can-mint n) (distinct (advance n) zero)))(check-sat)(pop)
; 5. Last valid ticket retires the namespace.
(push)(assert (= n last))(assert (distinct (advance n) zero))(check-sat)(pop)
; 6. A successful step strictly progresses or exhausts.
(push)(assert (can-mint n))(assert (not (later n (advance n))))(check-sat)(pop)
; 7. Arbitrarily later mint points cannot repeat a previous ticket.
(push)(assert (later n m))(assert (can-mint m))(assert (= n m))(check-sat)(pop)
; 8. Later relation is closed under an additional successful step.
(push)(assert (later n m))(assert (can-mint m))(assert (not (later n (advance m))))(check-sat)(pop)
; 9. A stale observed mint point cannot equal a later current value.
(push)(assert (later n m))(assert (= n m))(check-sat)(pop)
; Witnesses: ordinary mint, signed boundary crossing, final mint, denial.
(push)(assert (= n one))(assert (can-mint n))(assert (= (advance n) #x0000000000000002))(check-sat)(pop)
(push)(assert (= n #x7fffffffffffffff))(assert (= (advance n) #x8000000000000000))(check-sat)(pop)
(push)(assert (= n last))(assert (can-mint n))(assert (= (advance n) zero))(check-sat)(pop)
(push)(assert (= n zero))(assert (not (can-mint n)))(assert (= (advance n) zero))(check-sat)(pop)

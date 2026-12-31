; 24-bit namespace and 40-bit sequence of the Java primitive ticket ledger.
; Models non-reused namespaces/sequences as an assumption. No JVM refinement.
(set-logic QF_BV)
(declare-const n (_ BitVec 24))
(declare-const m (_ BitVec 24))
(declare-const s (_ BitVec 40))
(declare-const t (_ BitVec 40))
(define-fun ns-valid ((x (_ BitVec 24))) Bool (distinct x #x000000))
(define-fun seq-valid ((x (_ BitVec 40))) Bool (and (distinct x #x0000000000) (bvult x #xffffffffff)))
(define-fun ticket ((x (_ BitVec 24)) (y (_ BitVec 40))) (_ BitVec 64) (concat x y))
(assert (and (ns-valid n) (ns-valid m) (seq-valid s) (seq-valid t)))
; 1-2: reserved tokens unreachable.
(push)(assert (= (ticket n s) #x0000000000000000))(check-sat)(pop)
(push)(assert (= (ticket n s) #xffffffffffffffff))(check-sat)(pop)
; 3-4: distinct namespace or sequence implies distinct ticket.
(push)(assert (distinct n m))(assert (= (ticket n s) (ticket m t)))(check-sat)(pop)
(push)(assert (distinct s t))(assert (= (ticket n s) (ticket n t)))(check-sat)(pop)
; 5-6: extraction is exact; next sequence cannot wrap.
(push)(assert (or (distinct ((_ extract 63 40) (ticket n s)) n) (distinct ((_ extract 39 0) (ticket n s)) s)))(check-sat)(pop)
(push)(assert (not (bvugt (bvadd s #x0000000001) s)))(check-sat)(pop)
; 7: last valid sequence advances to a non-issuable sentinel.
(push)(assert (= s #xfffffffffe))(assert (seq-valid (bvadd s #x0000000001)))(check-sat)(pop)
; 8: 32-bit namespace issuer can advance last legal namespace without wrapping.
(push)(assert (= n #xffffff))(assert (distinct (bvadd ((_ zero_extend 8) n) #x00000001) #x01000000))(check-sat)(pop)
; Legal boundary witnesses.
(push)(assert (= n #xffffff))(assert (= s #xfffffffffe))(check-sat)(pop)
(push)(assert (= n #x800000))(assert (= s #x0000000001))(check-sat)(pop)
; Defective controls: omit namespace; admit the reserved all-ones sequence.
(push)(assert (distinct n m))(assert (= s t))(assert (= ((_ zero_extend 24) s) ((_ zero_extend 24) t)))(check-sat)(pop)
(push)(assert (= n #xffffff))(assert (= (ticket n #xffffffffff) #xffffffffffffffff))(check-sat)(pop)

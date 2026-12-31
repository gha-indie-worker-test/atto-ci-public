; Two independent eligible resource requests, capacity-one ready ledger.
; Atomic host transitions, no scheduler liveness or implementation theorem.
(set-logic QF_BV)
(declare-const p (_ BitVec 2)) ; pending eligible
(declare-const h (_ BitVec 2)) ; retained hints
(declare-const r (_ BitVec 2)) ; zero or one ready reservation
(declare-const o (_ BitVec 2)) ; physical ownership, independent cells
(declare-const c (_ BitVec 2)) ; cancelled
(declare-const s Bool) ; sticky signal
(declare-const t (_ BitVec 2))
(declare-const op (_ BitVec 3))
(define-fun single ((x (_ BitVec 2))) Bool (or (= x #b01) (= x #b10)))
(define-fun inv ((p (_ BitVec 2))(h (_ BitVec 2))(r (_ BitVec 2))(o (_ BitVec 2))(c (_ BitVec 2))(s Bool)) Bool
 (and (or (= r #b00) (single r)) (= (bvand r p) r)
      (= (bvand p o) #b00) (= (bvand p c) #b00)
      (=> (and (= r #b00) (not s)) (= (bvand p h) p))))
(assert (inv p h r o c s))
(assert (single t))
; 0 publish, 1 snapshot, 2 admit, 3 discard FULL hint,
; 4 dispatch, 5 cancel, 6 release, 7 busy/stutter.
(define-fun pub () Bool (and (= op #b000) (= (bvand t (bvor p (bvor o c))) #b00)))
(define-fun snap () Bool (= op #b001))
(define-fun admit () Bool (and (= op #b010) (= r #b00) (= (bvand p (bvand h t)) t)))
(define-fun full () Bool (and (= op #b011) (distinct r #b00) (= (bvand p (bvand h t)) t) (= (bvand r t) #b00)))
(define-fun dispatch () Bool (and (= op #b100) (distinct r #b00)))
(define-fun cancel () Bool (= op #b101))
(define-fun release () Bool (and (= op #b110) (= (bvand o t) t)))
(define-fun retract () Bool (and cancel (= r t)))
(define-fun p2 () (_ BitVec 2) (ite pub (bvor p t) (ite dispatch (bvand p (bvnot r)) (ite cancel (bvand p (bvnot t)) p))))
(define-fun h2 () (_ BitVec 2) (ite snap (bvand p (bvnot r)) (ite (or admit full cancel) (bvand h (bvnot t)) h)))
(define-fun r2 () (_ BitVec 2) (ite admit t (ite (or dispatch retract) #b00 r)))
(define-fun o2 () (_ BitVec 2) (ite dispatch (bvor o r) (ite release (bvand o (bvnot t)) o)))
(define-fun c2 () (_ BitVec 2) (ite cancel (bvor c t) c))
(define-fun s2 () Bool (ite (or pub dispatch retract) true (ite snap false s)))
; Initial state, induction, no ownership at admission, full stutter on
; ownership/pending/ready, capacity release notifies, dispatch only ready,
; cancelled pending removed, cancellation retains actual owner, busy stutters.
(push)(assert (not (inv #b00 #b00 #b00 #b00 #b00 false)))(check-sat)(pop)
(push)(assert (not (inv p2 h2 r2 o2 c2 s2)))(check-sat)(pop)
(push)(assert admit)(assert (distinct o2 o))(check-sat)(pop)
(push)(assert full)(assert (or (distinct p2 p) (distinct r2 r) (distinct o2 o)))(check-sat)(pop)
(push)(assert (or dispatch retract))(assert (not s2))(check-sat)(pop)
(push)(assert (distinct (bvand o2 (bvnot o)) #b00))(assert (not dispatch))(check-sat)(pop)
(push)(assert cancel)(assert (distinct (bvand p2 t) #b00))(check-sat)(pop)
(push)(assert cancel)(assert (distinct o2 o))(check-sat)(pop)
(push)(assert (= op #b111))(assert (or (distinct p2 p) (distinct h2 h) (distinct r2 r) (distinct o2 o) (distinct c2 c) (distinct s2 s)))(check-sat)(pop)
(push)(assert dispatch)(assert (distinct (bvand o2 r) r))(check-sat)(pop)
; Control and reachability witnesses, not executed mutants.
(push)(assert full)(assert (= p #b11))(assert (= r #b01))(check-sat)(pop)
(push)(assert dispatch)(assert (= p #b11))(assert (= h #b00))(assert (not s))(check-sat)(pop)
(push)(assert retract)(assert (= p #b11))(assert (= h #b00))(assert (not s))(check-sat)(pop)
(push)(assert cancel)(assert (= (bvand o t) t))(check-sat)(pop)
(push)(assert snap)(assert (= p #b11))(assert (= r #b00))(assert s)(check-sat)(pop)

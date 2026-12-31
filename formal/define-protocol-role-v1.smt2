; Candidate multiparty role/edge admission, not an existing compiler profile.
(set-logic QF_BV)
; States 0=request, 1=reply, 2=terminal; 3 invalid.
(declare-const s (_ BitVec 2))
(declare-const sender Bool) ; false Client, true Server
(declare-const receiver Bool)
(declare-const msg (_ BitVec 2)) ; 0 request, 1 response, 2 failure, 3 invalid
(declare-const payload_ok Bool)
(declare-const live Bool)
(declare-const generation (_ BitVec 64))
(declare-const token (_ BitVec 64))
(define-fun req () Bool (and (= s #b00) (not sender) receiver (= msg #b00)))
(define-fun reply () Bool (and (= s #b01) sender (not receiver) (or (= msg #b01) (= msg #b10))))
(define-fun authority () Bool (and live (= generation token) (distinct generation #x0000000000000000) payload_ok))
(define-fun admit () Bool (and authority (or req reply)))
(define-fun next () (_ BitVec 2) (ite admit (ite req #b01 #b10) s))
(assert (distinct s #b11))
; Eight UNSAT obligations.
(push)(assert (and (not admit) (distinct next s)))(check-sat)(pop)
(push)(assert (and admit (or (not live) (not payload_ok) (distinct token generation) (= generation #x0000000000000000))))(check-sat)(pop)
(push)(assert (and admit (= sender receiver)))(check-sat)(pop)
(push)(assert (and (= s #b10) (or admit (distinct next #b10))))(check-sat)(pop)
(push)(assert (and (= s #b00) (= next #b10)))(check-sat)(pop)
(push)(assert (and admit (= s #b01) (or (distinct next #b10) (not sender) receiver (= msg #b00))))(check-sat)(pop)
(push)(assert (and req reply))(check-sat)(pop)
(push)(assert (and admit (= msg #b11)))(check-sat)(pop)
; Six SAT controls: three legitimate edges, three weakened-guard witnesses.
(push)(assert (and admit req))(check-sat)(pop)
(push)(assert (and admit reply (= msg #b01)))(check-sat)(pop)
(push)(assert (and admit reply (= msg #b10)))(check-sat)(pop)
(push)(assert (and authority (= s #b00) sender (= msg #b00) (not admit)))(check-sat)(pop)
(push)(assert (and req live payload_ok (distinct generation token) (not admit)))(check-sat)(pop)
(push)(assert (and reply live (= generation token) (distinct generation #x0000000000000000) (not payload_ok) (not admit)))(check-sat)(pop)

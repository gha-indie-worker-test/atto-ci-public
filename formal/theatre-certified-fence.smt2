(set-logic QF_LIA)
; Atomic journal sink abstraction. Cryptographic validation and unique membership are assumed.
; Phase: 0 active, 1 sealed, 2 restoring. No direct legacy writes.
(declare-const owner Int)(declare-const epoch Int)(declare-const gen Int)
(declare-const phase Int)(declare-const debt Int)(declare-const limit Int)
(declare-const co Int)(declare-const ce Int)(declare-const cg Int)
(declare-const target Int)(declare-const ne Int)(declare-const ng Int)
(declare-const keyOK Bool)(declare-const clusterOK Bool)(declare-const signedOK Bool)
(declare-const votes Int)(declare-const ticketOK Bool)
(assert (and (> limit 0) (<= 0 epoch limit) (<= 1 gen limit) (<= 0 phase 2) (>= debt 0) (=> (= phase 2) (= debt 0)) (<= 0 votes 3)))
(define-fun exact () Bool (and (= owner co) (= epoch ce) (= gen cg)))
(define-fun transfer () Bool (and exact keyOK clusterOK signedOK (>= votes 2) (>= phase 1) (= debt 0) (< epoch limit) (< gen limit) (= ne (+ epoch 1)) (= ng (+ gen 1))))
(define-fun commit () Bool (and exact ticketOK (< phase 2) (> debt 0)))
(define-fun next-owner () Int (ite transfer target owner))
(define-fun next-epoch () Int (ite transfer ne epoch))
(define-fun next-gen () Int (ite transfer ng gen))
(define-fun next-phase () Int (ite transfer 2 phase))
; Transfer invalidates every pre-transfer token even for same-host restart.
(push)(assert transfer)(assert (and (= owner next-owner) (= epoch next-epoch) (= gen next-gen)))(check-sat)(pop)
; Stale commit cannot pass the exact comparison after a transfer, even after publication.
(push)(assert transfer)(assert (= ce next-epoch))(assert (= cg next-gen))(assert ticketOK)(check-sat)(pop)
; No transfer with live debt or before seal.
(push)(assert transfer)(assert (or (> debt 0) (= phase 0)))(check-sat)(pop)
; No minority or unverified certificate.
(push)(assert transfer)(assert (or (< votes 2) (not keyOK) (not clusterOK) (not signedOK)))(check-sat)(pop)
; Exhaustion and monotonicity.
(push)(assert transfer)(assert (or (> next-epoch limit) (> next-gen limit) (<= next-epoch epoch) (<= next-gen gen)))(check-sat)(pop)
; Invalid transfer cannot alter any authority field.
(push)(assert (not transfer))(assert (or (distinct next-owner owner) (distinct next-epoch epoch) (distinct next-gen gen) (distinct next-phase phase)))(check-sat)(pop)
; No journal effect while restoring or without exact live ticket.
(push)(assert commit)(assert (or (= phase 2) (not exact) (not ticketOK)))(check-sat)(pop)
; Reachability of legitimate same-host transfer and sealed settlement.
(push)(assert transfer)(assert (= target owner))(check-sat)(pop)
(push)(assert commit)(assert (= phase 1))(check-sat)(pop)
; Defective authority comparator: owner alone accepts an old token on same-host restart.
(push)(assert transfer)(assert (= target owner))(assert (= co next-owner))(assert (distinct ce next-epoch))(check-sat)(pop)
; Defective vote counter: two messages from the same voter are not a majority.
(declare-const message-count Int)(declare-const unique-count Int)
(push)(assert (= message-count 2))(assert (= unique-count 1))(assert (>= message-count 2))(check-sat)(pop)

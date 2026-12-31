; Host-only abstract projection and conjunction refinement.
(set-logic QF_UF)
(declare-const root-valid Bool)
(declare-const accessible Bool)
(declare-const reached Bool)
(declare-const present Bool)
(declare-const requires-read Bool)
(declare-const value-match Bool)
(declare-const prior-success Bool)
(declare-const prior-upper Bool)
(declare-const prior-lower Bool)
(declare-const upper Bool)
(declare-const lower Bool)
(declare-const extra-field Bool)
(define-fun fault () Bool (and reached (not (and root-valid accessible))))
(define-fun read-field () Bool (and reached root-valid accessible present requires-read))
(define-fun success () Bool (and reached root-valid accessible present (or (not requires-read) value-match)))
(define-fun next-success () Bool (and prior-success success))
(define-fun valid-bounds () Bool (and (=> prior-lower prior-success) (=> prior-success prior-upper) (=> lower success) (=> success upper)))
; No field read without root/access/presence/reached/read requirement.
(push)(assert read-field)(assert (not (and reached root-valid accessible present requires-read)))(check-sat)(pop)
; Fault never becomes match or read.
(push)(assert fault)(assert (or success read-field))(check-sat)(pop)
; Presence without read requirement has no value dependence.
(push)(assert (and reached root-valid accessible present (not requires-read)))(assert (or read-field (not success)))(check-sat)(pop)
; Missing field cannot satisfy even a value test matching None.
(push)(assert (not present))(assert success)(check-sat)(pop)
; Inductive conjunction bounds preserve lower => actual => upper.
(push)(assert valid-bounds)(assert (not (and (=> (and prior-lower lower) next-success) (=> next-success (and prior-upper upper)))))(check-sat)(pop)
; Prior mismatch excludes next conjunction success.
(push)(assert (not prior-success))(assert next-success)(check-sat)(pop)
; Negative controls: missing root guard, projection for presence, replacing AND by OR.
(push)(assert (and reached accessible present requires-read (not root-valid)))(assert (not read-field))(check-sat)(pop)
(push)(assert (and reached root-valid accessible present (not requires-read)))(assert (not read-field))(check-sat)(pop)
(push)(assert (or prior-success success))(assert (not next-success))(check-sat)(pop)

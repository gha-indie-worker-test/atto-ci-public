(set-logic QF_BV)
(declare-const old (_ BitVec 64))
(declare-const src (_ BitVec 64))
(declare-const b (_ BitVec 8))
(assert (or (= b #x00) (= b #x01)))
(define-fun low () (_ BitVec 64) ((_ zero_extend 56) b))
(define-fun byte_store () (_ BitVec 64) (concat ((_ extract 63 8) old) b))
(define-fun partial_load () (_ BitVec 64) (concat ((_ extract 63 8) old) b))
; Byte store retains seven neighboring bytes and writes the exact Boolean.
(push)(assert (distinct ((_ extract 63 8) byte_store) ((_ extract 63 8) old)))(check-sat)(pop)
(push)(assert (distinct ((_ extract 7 0) byte_store) b))(check-sat)(pop)
; Zero extension canonicalizes the full register.
(push)(assert (not (or (= low (_ bv0 64)) (= low (_ bv1 64)))))(check-sat)(pop)
; A byte store followed by a zero-extended load recovers the Boolean.
(push)(assert (distinct ((_ zero_extend 56) ((_ extract 7 0) byte_store)) low))(check-sat)(pop)
; Full-width float bit transfer retains both halves, including NaN payloads.
(push)(assert (distinct (concat ((_ extract 63 32) src) ((_ extract 31 0) src)) src))(check-sat)(pop)
; Negative controls: wide store, partial-register write, narrow float write.
(push)(assert (distinct low byte_store))(check-sat)(pop)
(push)(assert (distinct partial_load low))(check-sat)(pop)
(push)(assert (distinct (concat ((_ extract 63 32) old) ((_ extract 31 0) src)) src))(check-sat)(pop)

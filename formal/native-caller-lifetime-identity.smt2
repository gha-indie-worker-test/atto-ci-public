; Serialized atomic issuer abstraction, with arbitrary positive exhaustion limit.
; Not a C11 memory-model, scheduler refinement, or fork/reload proof.
(set-logic QF_LIA)
(declare-const M Int)
(declare-const n Int)
(declare-const old Int)
(declare-const own Int)
(declare-const current Int)
(declare-const snapshot Int)
(define-fun valid-next ((x Int)) Bool (and (<= 1 x) (<= x M)))
(define-fun issued ((x Int)(next Int)) Bool (and (<= 1 x) (< x next)))
(define-fun matches ((o Int)(c Int)) Bool (and (> o 0) (= o c)))
(assert (> M 1))
; Initialization preserves the issuer bound.
(push)(assert (not (valid-next 1)))(check-sat)(pop)
(assert (valid-next n))
; Successful issuance cannot collide with any historical identity.
(push)(assert (< n M))(assert (issued old n))(assert (= old n))(check-sat)(pop)
; Issued token is nonzero, becomes historical, and next stays in bounds.
(push)(assert (< n M))(assert (not (and (issued n (+ n 1)) (valid-next (+ n 1)))))(check-sat)(pop)
; All historical tokens stay historical after a successful issue.
(push)(assert (< n M))(assert (issued old n))(assert (not (issued old (+ n 1))))(check-sat)(pop)
; A replacement lifetime receives a fresh token, never its old owner's token.
(push)(assert (< n M))(assert (issued own n))(assert (matches own n))(check-sat)(pop)
; Foreign comparison at unbound TLS zero always denies.
(push)(assert (issued own n))(assert (matches own 0))(check-sat)(pop)
; Exhaustion forbids successful issue.
(push)(assert (= n M))(assert (< n M))(check-sat)(pop)
; A CAS with a stale observed snapshot cannot successfully issue.
(push)(assert (< snapshot n))(assert (= snapshot n))(check-sat)(pop)
; Mutants: recycle an old identity; accept zero equality; wrap issuer to 1.
(push)(assert (issued own n))(assert (matches own own))(check-sat)(pop)
(push)(assert (= own 0))(assert (= current 0))(assert (= own current))(check-sat)(pop)
(push)(assert (= n M))(assert (issued old n))(assert (= old 1))(check-sat)(pop)

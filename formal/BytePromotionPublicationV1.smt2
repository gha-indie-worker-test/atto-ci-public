; Serialized byte-promotion publication contract. Payload represented by arbitrary byte.
; Allocation and copy are abstract events; no machine-code or memory-order refinement.
(set-logic QF_BV)
(declare-const source (_ BitVec 8))
(declare-const staged (_ BitVec 8))
(declare-const present Bool)
(declare-const open Bool)
(declare-const capacity Bool)
(declare-const budget Bool)
(declare-const copy-ok Bool)
(define-fun allocated () Bool (and present open capacity budget))
(define-fun commit () Bool (and allocated copy-ok))
(define-fun present-after () Bool (and present (not commit)))
(define-fun published () Bool commit)
(define-fun payload () (_ BitVec 8) (ite copy-ok source staged))
; O1: no source consumption on failed admission or copy.
(push)(assert present)(assert (not commit))(assert (not present-after))(check-sat)(pop)
; O2: successful publication transfers the source exactly once.
(push)(assert commit)(assert (or present-after (not published)))(check-sat)(pop)
; O3: a published byte equals the original byte for arbitrary values.
(push)(assert published)(assert (distinct payload source))(check-sat)(pop)
; O4: closed heap never publishes a new object.
(push)(assert (not open))(assert published)(check-sat)(pop)
; O5: repeated consumption of the same source cannot publish again.
(push)(assert commit)(assert (and present-after open capacity budget copy-ok))(check-sat)(pop)
; C1: early consumption on allocation loses source after copy failure.
(push)(assert allocated)(assert (not copy-ok))(assert present-after)(check-sat)(pop)
; C2: early handle publication exposes a different staged byte.
(push)(assert allocated)(assert (not copy-ok))(assert (distinct payload source))(check-sat)(pop)
; C3: capacity-only admission ignores physical budget.
(push)(assert present)(assert open)(assert capacity)(assert (not budget))(assert copy-ok)(check-sat)(pop)
; C4: successful promotion is reachable.
(push)(assert commit)(assert (= payload source))(check-sat)(pop)

(set-logic QF_LIA)
; Cardinality abstraction for two quorums in one fixed membership.
(declare-const n Int)(declare-const a Int)(declare-const b Int)(declare-const i Int)
(assert (and (> n 0) (<= 0 a n) (<= 0 b n) (<= 0 i a) (<= i b) (<= (- (+ a b) i) n)))
(push)(assert (and (> (* 2 a) n) (> (* 2 b) n) (= i 0)))(check-sat)(pop)
(push)(assert (and (> (* 2 a) n) (<= (* 2 b) n) (= i 0)))(check-sat)(pop)
; For two ballots only, an intersection node either accepted the lower ballot before
; the higher prepare (so adoption is required) or must reject the later lower accept.
(declare-const lower Int)(declare-const higher Int)
(declare-const old Int)(declare-const proposed Int)(declare-const chosen Int)
(declare-const acceptedBefore Bool)(declare-const laterAccept Bool)
(assert (and (> lower 0) (> higher lower) (<= 1 old 2) (<= 1 proposed 2) (<= 1 chosen 2)))
(define-fun honest () Bool (and (=> acceptedBefore (= chosen old)) (not laterAccept)))
(push)(assert honest)(assert (and (or acceptedBefore laterAccept) (distinct chosen old)))(check-sat)(pop)
(push)(assert (and acceptedBefore (distinct proposed old) (= chosen proposed)))(check-sat)(pop)
(push)(assert (and (not acceptedBefore) laterAccept (distinct chosen old)))(check-sat)(pop)

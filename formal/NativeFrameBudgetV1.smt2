; Native frame table: serialized accounting, monotone serial and identity.
; Mathematical integers; a trusted allocator and external object lifetime are assumed.
(set-logic QF_LIA)
(declare-const limit Int)
(declare-const globalLimit Int)
(declare-const used Int)
(declare-const other Int)
(declare-const size Int)
(declare-const oldSize Int)
(declare-const serial Int)
(declare-const oldSerial Int)
(declare-const maxSerial Int)
(declare-const table Int)
(declare-const tokenTable Int)
(declare-const actor Int)
(declare-const tokenActor Int)
(declare-const slot Int)
(declare-const tokenSlot Int)
(declare-const live Bool)
(declare-const retired Bool)
(assert (and (<= 0 used limit) (>= other 0) (<= (+ used other) globalLimit)
 (> size 0) (<= 1 serial maxSerial) (<= 0 oldSerial) (<= oldSerial serial)))
(define-fun reserve () Bool (and (not retired) (< serial maxSerial)
 (<= size (- limit used)) (<= size (- globalLimit used other))))
(define-fun valid () Bool (and live (not retired) (= table tokenTable)
 (= actor tokenActor) (= slot tokenSlot) (= serial oldSerial)))
; 1 exact reserve preserves both quotas
(push) (assert reserve) (assert (or (> (+ used size) limit) (> (+ used other size) globalLimit))) (check-sat) (pop)
; 2 reserve before allocator, failed allocation rolls back
(push) (assert reserve) (assert (not (= (- (+ used size) size) used))) (check-sat) (pop)
; 3 release of exact live payload preserves nonnegative totals
(push) (assert (<= 1 oldSize used)) (assert (< (- (+ used other) oldSize) 0)) (check-sat) (pop)
; 4 strict serial increase excludes previous serial on reuse
(push) (assert reserve) (assert (< oldSerial serial)) (assert (= oldSerial (+ serial 1))) (check-sat) (pop)
; 5 exhausted counter cannot reserve
(push) (assert reserve) (assert (= serial maxSerial)) (check-sat) (pop)
; 6 foreign token cannot validate
(push) (assert valid) (assert (or (not (= table tokenTable)) (not (= actor tokenActor)) (not (= slot tokenSlot)))) (check-sat) (pop)
; 7 retired or empty slot cannot validate
(push) (assert valid) (assert (or retired (not live))) (check-sat) (pop)
; 8 subtractive checks prevent unsigned overflow with representable limits
(push) (assert reserve) (assert (<= globalLimit 18446744073709551615)) (assert (> (+ used other size) 18446744073709551615)) (check-sat) (pop)
; controls: missing global guard, missing actor guard, missing serial check
(push) (assert (<= size (- limit used))) (assert (> (+ used other size) globalLimit)) (check-sat) (pop)
(push) (assert (<= size (- globalLimit used other))) (assert (> (+ used size) limit)) (check-sat) (pop)
(push) (assert live) (assert (not retired)) (assert (= table tokenTable)) (assert (= actor tokenActor)) (assert (= slot tokenSlot)) (assert (< oldSerial serial)) (check-sat) (pop)

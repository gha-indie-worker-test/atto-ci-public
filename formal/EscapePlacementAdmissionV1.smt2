; Trusted seven-bit may facts checked against a complete linear trace.
(set-logic QF_BV)
(declare-const m (_ BitVec 7))
(declare-const extra (_ BitVec 7))
(declare-const complete Bool)
(declare-const escaped Bool)
(declare-const suspended Bool)
(declare-const dynamic Bool)
(define-fun admit ((mask (_ BitVec 7))) Bool
  (and complete (= (bvand mask #b1111000) #b0000000)
    (or (= (bvand mask #b0000011) #b0000000) escaped)
    (or (= (bvand mask #b0000100) #b0000000) suspended)))
(define-fun stack () Bool (and (admit m) (not escaped) (not suspended) (not dynamic)))
(define-fun continuation () Bool (and (admit m) (not escaped) suspended (not dynamic)))
; O1: additional may facts cannot turn a denial into admission.
(push)(assert (not (admit m)))(assert (admit (bvor m extra)))(check-sat)(pop)
; O2: stack never retains any known escape boundary.
(push)(assert stack)(assert (distinct m #b0000000))(check-sat)(pop)
; O3: continuation may only retain the suspension bit.
(push)(assert continuation)(assert (distinct (bvand m #b1111011) #b0000000))(check-sat)(pop)
; O4: incomplete coverage cannot authorize placement.
(push)(assert (not complete))(assert (admit m))(check-sat)(pop)
; O5: returned or stored object must be classified as heap, not local.
(push)(assert (admit m))(assert (distinct (bvand m #b0000011) #b0000000))(assert (not escaped))(check-sat)(pop)
; C1: partial graph with zero observed escapes is reachable.
(push)(assert (not complete))(assert (= m #b0000000))(check-sat)(pop)
; C2: ignoring deferred retention would permit stack incorrectly.
(push)(assert complete)(assert (not escaped))(assert (not suspended))(assert (not dynamic))(assert (= m #b1000000))(check-sat)(pop)
; C3: stack is nonvacuous.
(push)(assert stack)(check-sat)(pop)
; C4: continuation is nonvacuous.
(push)(assert continuation)(assert (= m #b0000100))(check-sat)(pop)

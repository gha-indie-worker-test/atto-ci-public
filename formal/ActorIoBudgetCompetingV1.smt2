; MODEL_ONLY: serialized admission/refund over two independent identities.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const used Int)
(declare-const a Int)
(declare-const b Int)
(declare-const other Int)
(declare-const liveA Bool)
(declare-const liveB Bool)
(define-fun charge ((live Bool) (extent Int)) Int (ite live extent 0))
(define-fun total ((la Bool) (lb Bool)) Int (+ other (charge la a) (charge lb b)))
(assert (and (>= cap 0) (>= other 0) (>= a 0) (>= b 0) (= used (total liveA liveB)) (<= used cap)))
; Admission is checked and committed as one atomic transition.
(define-fun admitA () Bool (and (not liveA) (<= a (- cap used))))
(define-fun a1 () Bool (or liveA admitA))
(define-fun u1 () Int (+ used (ite admitA a 0)))
(define-fun admitB () Bool (and (not liveB) (<= b (- cap u1))))
(define-fun b2 () Bool (or liveB admitB))
(define-fun u2 () Int (+ u1 (ite admitB b 0)))
; Refund exactly once; a second settlement must be inert.
(define-fun r1 () Int (- u2 (charge a1 a)))
(define-fun r2 () Int (- r1 (charge false a)))
(define-fun r3 () Int (- r2 (charge b2 b)))
(push)(assert (not (= u1 (total a1 liveB))))(check-sat)(pop)
(push)(assert (not (= u2 (total a1 b2))))(check-sat)(pop)
(push)(assert (not (<= 0 u2 cap)))(check-sat)(pop)
(push)(assert (not (= r1 (total false b2))))(check-sat)(pop)
(push)(assert (distinct r1 r2))(check-sat)(pop)
(push)(assert (distinct r3 other))(check-sat)(pop)
(push)(assert (not (<= 0 r3 r2 r1 u2 cap)))(check-sat)(pop)
; Competing full-capacity requests cannot both win.
(push)(assert (not liveA))(assert (not liveB))(assert (> cap 0))(assert (= a cap))(assert (= b cap))(assert admitA)(assert admitB)(check-sat)(pop)
; Negative control: stale preflight allows both to pass and exceed capacity.
(push)(assert (not liveA))(assert (not liveB))(assert admitA)(assert (<= b (- cap used)))(assert (> (+ used a b) cap))(check-sat)(pop)
; Witness both admissions possible if their combined extents fit.
(push)(assert (not liveA))(assert (not liveB))(assert (> a 0))(assert (> b 0))(assert admitA)(assert admitB)(check-sat)(pop)
; Witness legitimate refund plus a stale duplicate refund would underflow.
(push)(assert a1)(assert (> a 0))(assert (< (- r1 a) 0))(check-sat)(pop)

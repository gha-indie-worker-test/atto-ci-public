; Arbitrary positive integer page size, Euclidean quotient/remainder witnesses.
; Unbounded integers, no symbolic division. No finite-width or OS refinement claim.
(set-logic QF_NIA)
(set-option :timeout 10000)
(declare-const p Int)
(declare-const c Int)
(declare-const r Int)
(declare-const e Int)
(declare-const cq Int)
(declare-const cr Int)
(declare-const rq Int)
(declare-const rr Int)
(declare-const eq Int)
(declare-const er Int)
(assert (and (> p 0) (>= r c 0) (>= e 0)))
(assert (and (>= cq 0) (>= cr 0) (< cr p) (= c (+ (* cq p) cr))))
(assert (and (>= rq 0) (>= rr 0) (< rr p) (= r (+ (* rq p) rr))))
(assert (and (>= eq 0) (>= er 0) (< er p) (= e (+ (* eq p) er))))
(define-fun ceilq () Int (+ eq (ite (= er 0) 0 1)))
(define-fun flooredcap () Int (* cq p))
(define-fun flooredreserve () Int (* rq p))
(define-fun roundedend () Int (* ceilq p))
; Exact admitted byte end iff ceiling page count fits cap page count.
(push)(assert (distinct (<= e flooredcap) (<= ceilq cq)))(check-sat)(pop)
; Rounded byte end fits raw cap iff ceiling page count fits cap count.
(push)(assert (distinct (<= roundedend c) (<= ceilq cq)))(check-sat)(pop)
; Cap and reserve ordering transfers to quotient ordering.
(push)(assert (> cq rq))(check-sat)(pop)
; Coverage and all bounds follow from these count witnesses.
(push)(assert (<= ceilq cq))(assert (or (< roundedend e) (> roundedend c) (> roundedend flooredreserve)))(check-sat)(pop)
; Aligned increment from arbitrary previous whole-page boundary.
(declare-const oq Int)
(define-fun old () Int (* oq p))
(push)(assert (and (>= oq 0) (<= old roundedend)))
(assert (or (< (- ceilq oq) 0) (< (- roundedend old) 0) (distinct (- roundedend old) (* (- ceilq oq) p))))(check-sat)(pop)
; Two reachable controls: partial raw cap admitted incorrectly, nonzero remainder.
(push)(assert (= p 4096))(assert (= c 4097))(assert (= e 4097))(assert (<= e c))(assert (> roundedend c))(check-sat)(pop)
(push)(assert (= p 4096))(assert (= e 1024))(assert (> er 0))(check-sat)(pop)

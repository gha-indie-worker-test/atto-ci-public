(set-logic QF_LIA)
; Counts of byte-sized and eight-byte spills, plus optional eight-byte scratch.
(declare-const b Int)
(declare-const w Int)
(declare-const s Int)
(declare-const other Int)
(assert (<= 0 b))(assert (<= 0 w))(assert (<= (+ b w) 128))
(assert (or (= s 0) (= s 1)))
(define-fun payload () Int (+ b (* 8 (+ w s))))
(define-fun frame () Int (* 16 (div (+ payload 15) 16)))
; Least aligned frame capable of storing all disjoint payload bytes.
(push)(assert (< frame payload))(check-sat)(pop)
(push)(assert (>= (- frame payload) 16))(check-sat)(pop)
(push)(assert (>= other payload))(assert (= (mod other 16) 0))(assert (< other frame))(check-sat)(pop)
(push)(assert (> frame 1040))(check-sat)(pop)
; Wide slots occupy [0,8*w), scratch follows if present, bytes follow both.
(declare-const i Int)
(declare-const j Int)
(push)(assert (<= 0 i))(assert (< i w))(assert (<= 0 j))(assert (< j b))(assert (> (+ (* 8 i) 8) (+ (* 8 (+ w s)) j)))(check-sat)(pop)
(push)(assert (= s 1))(assert (<= 0 j))(assert (< j b))(assert (> (+ (* 8 w) 8) (+ (* 8 (+ w s)) j)))(check-sat)(pop)
; Removing the final alignment is observably invalid.
(push)(assert (distinct (mod payload 16) 0))(check-sat)(pop)
; Historical ID order can exceed the minimal frame: Bool, i64, f64, Bool, scratch.
(push)(assert (= b 2))(assert (= w 2))(assert (= s 1))(assert (< frame 48))(check-sat)(pop)

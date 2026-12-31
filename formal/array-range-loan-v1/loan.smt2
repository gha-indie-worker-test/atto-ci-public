; Conservative owner-wide loan admission, initialized prefix only.
; Mathematical integer bounds, trusted exclusive arena ownership, atomic actions.
; No Rust compiler, scheduler, physical pointer or concurrent refinement.
(set-logic QF_LIA)
(declare-const len Int)
(declare-const cap Int)
(declare-const lo Int)
(declare-const hi Int)
(declare-const idx Int)
(declare-const readers Int)
(declare-const writer Bool)
(declare-const live Bool)
(declare-const op Int)
; 0 read acquire, 1 write acquire, 2 append, 3 reset, 4 read release, 5 write release.
(assert (and (<= 0 len cap) (<= cap 2097152) (<= 0 readers) (=> writer (= readers 0))))
(define-fun valid_range () Bool (and (<= 0 lo hi len)))
(define-fun valid_idx () Bool (and (<= 0 idx) (< idx (- hi lo))))
(define-fun vacant () Bool (and (= readers 0) (not writer)))
(define-fun allowed () Bool (and live
 (or (and (= op 0) valid_range (not writer))
     (and (= op 1) valid_range vacant)
     (and (or (= op 2) (= op 3)) vacant)
     (and (= op 4) (> readers 0))
     (and (= op 5) writer))))
(define-fun nr () Int (+ readers (ite (and allowed (= op 0)) 1 (ite (and allowed (= op 4)) (- 1) 0))))
(define-fun nw () Bool (ite (and allowed (= op 1)) true (ite (and allowed (= op 5)) false writer)))
; Inductive reader/writer exclusion and nonnegative count.
(push)(assert (or (< nr 0) (and nw (> nr 0))))(check-sat)(pop)
; No resize/reset during any live loan.
(push)(assert (or (= op 2) (= op 3)))(assert allowed)(assert (not vacant))(check-sat)(pop)
; Invalid or stale authority cannot acquire even an empty loan.
(push)(assert (or (= op 0) (= op 1)))(assert allowed)(assert (or (not live) (not valid_range)))(check-sat)(pop)
; Denial is metadata-atomic.
(push)(assert (not allowed))(assert (or (distinct nr readers) (distinct nw writer)))(check-sat)(pop)
; Full cell access is inside initialized prefix and requested span.
(push)(assert valid_range)(assert valid_idx)(assert (or (< (* 8 (+ lo idx)) (* 8 lo)) (> (* 8 (+ lo idx 1)) (* 8 hi)) (> (* 8 (+ lo idx 1)) (* 8 len))))(check-sat)(pop)
; Cannot access spare capacity by choosing an index that narrows to a valid value.
(push)(assert valid_range)(assert valid_idx)(assert (>= (+ lo idx) len))(check-sat)(pop)
; All byte endpoints are <= arena max 16MiB.
(push)(assert valid_range)(assert (> (* 8 hi) 16777216))(check-sat)(pop)
; Nonvacuity: overlapping readers, an exclusive writer, append after closure.
(push)(assert (= op 0))(assert (> readers 0))(assert allowed)(check-sat)(pop)
(push)(assert (= op 1))(assert allowed)(check-sat)(pop)
(push)(assert (= op 2))(assert allowed)(check-sat)(pop)
; Weakened-rule witnesses: writer during reader; append during writer; capacity instead of length; stale empty.
(push)(assert live)(assert valid_range)(assert (> readers 0))(assert (= op 1))(assert (not allowed))(check-sat)(pop)
(push)(assert live)(assert writer)(assert (= op 2))(assert (not allowed))(check-sat)(pop)
(push)(assert (<= 0 lo hi cap))(assert (> hi len))(assert (not valid_range))(check-sat)(pop)
(push)(assert (not live))(assert (= lo hi 0))(assert (= op 0))(assert (not allowed))(check-sat)(pop)

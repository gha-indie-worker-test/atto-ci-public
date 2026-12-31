; Mathematical-integer proof of the guarded budget step.
; Bridge: unsigned values are nonnegative; used<=budget makes rem exact;
; pad<=rem makes rem-pad exact; slot<=rem-pad prevents either sum wrapping.
(set-logic QF_LIA)
(declare-const budget Int)
(declare-const used Int)
(declare-const pad Int)
(declare-const slot Int)
(define-fun max () Int 18446744073709551615)
(assert (and (<= 0 used) (<= used budget) (<= budget max) (<= 0 pad)
  (< 0 slot) (<= pad (- budget used)) (<= slot (- budget used pad))))
(assert (or (< (+ used pad) used) (< (+ used pad slot) (+ used pad))
  (> (+ used pad slot) budget) (> (+ used pad slot) max)))
(check-sat)

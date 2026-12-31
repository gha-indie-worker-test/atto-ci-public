(set-logic QF_AUFBV)
; Abstract 128-bit XMM roots, 64-bit memory payload, distinct register indices.
(declare-const regs (Array (_ BitVec 4) (_ BitVec 128)))
(declare-const s (_ BitVec 4))
(declare-const d (_ BitVec 4))
(declare-const probe (_ BitVec 4))
(declare-const memory (_ BitVec 64))
(define-fun lo ((v (_ BitVec 128))) (_ BitVec 64) ((_ extract 63 0) v))
(define-fun hi ((v (_ BitVec 128))) (_ BitVec 64) ((_ extract 127 64) v))
(define-fun mov () (Array (_ BitVec 4) (_ BitVec 128))
  (store regs d (concat (hi (select regs d)) (lo (select regs s)))))
(define-fun load () (Array (_ BitVec 4) (_ BitVec 128))
  (store regs d (concat (_ bv0 64) memory)))
; Register move preserves old destination high half and copies source low half.
(push)(assert (distinct (hi (select mov d)) (hi (select regs d))))(check-sat)(pop)
(push)(assert (distinct (lo (select mov d)) (lo (select regs s))))(check-sat)(pop)
; Load writes the complete root, with zero high half.
(push)(assert (distinct (hi (select load d)) (_ bv0 64)))(check-sat)(pop)
(push)(assert (distinct (lo (select load d)) memory))(check-sat)(pop)
; Neither form changes any other root.
(push)(assert (distinct probe d))(assert (or (distinct (select mov probe) (select regs probe)) (distinct (select load probe) (select regs probe))))(check-sat)(pop)
; Self move is an exact identity, including high bits.
(push)(assert (= s d))(assert (distinct mov regs))(check-sat)(pop)
; A full-register move is not equivalent to scalar register move.
(push)(assert (distinct s d))(assert (distinct (hi (select regs s)) (hi (select regs d))))(assert (distinct (store regs d (select regs s)) mov))(check-sat)(pop)
; A preserving memory load is not equivalent to a clearing load.
(push)(assert (distinct (hi (select regs d)) (_ bv0 64)))(assert (distinct (store regs d (concat (hi (select regs d)) memory)) load))(check-sat)(pop)
; Allocating an independently live high lane across a scalar load is unsound.
(push)(assert (distinct (hi (select regs d)) (hi (select load d))))(check-sat)(pop)

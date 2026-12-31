(set-logic QF_LIA)
; Abstract sequential region of arbitrary finite length n.
; f is the first failing instruction, or n for no failure.
; phase: 0 running, 1 normal exit, 2 exceptional exit.
; p is the initialized prefix length, not merely the instruction cursor.
(declare-const n Int)
(declare-const f Int)
(declare-const p Int)
(declare-const phase Int)
(define-fun input-ok () Bool (and (<= 1 n) (<= 0 f) (<= f n)))
(define-fun inv ((q Int) (s Int)) Bool
  (or (and (= s 0) (<= 0 q) (<= q f) (<= q n))
      (and (= s 1) (= f n) (= q n))
      (and (= s 2) (< f n) (= q f))))
(define-fun next-phase () Int
  (ite (not (= phase 0)) phase
    (ite (= p n) 1 (ite (= p f) 2 0))))
(define-fun next-prefix () Int
  (ite (and (= phase 0) (< p n) (< p f)) (+ p 1) p))
(define-fun rank ((q Int) (s Int)) Int
  (ite (= s 0) (+ (- n q) 1) 0))
(assert input-ok)
; 1. Initialization establishes the invariant.
(push)
(assert (not (inv 0 0)))
(check-sat)
(pop)
; 2. Arbitrary inductive step preserves the invariant.
(push)
(assert (inv p phase))
(assert (not (inv next-prefix next-phase)))
(check-sat)
(pop)
; 3. Every live step strictly decreases a positive natural rank.
(push)
(assert (inv p phase))
(assert (= phase 0))
(assert (or (<= (rank p phase) 0) (< (rank next-prefix next-phase) 0)
            (>= (rank next-prefix next-phase) (rank p phase))))
(check-sat)
(pop)
; 4. A normal exit initializes every instruction and is fault-free.
(push)
(assert (inv p phase))
(assert (= phase 1))
(assert (or (not (= p n)) (not (= f n))))
(check-sat)
(pop)
; 5. An exceptional exit freezes precisely the prefix before the failure.
(push)
(assert (inv p phase))
(assert (= phase 2))
(assert (or (not (= p f)) (>= p n)))
(check-sat)
(pop)
; 6. Terminal states are stable under further abstract steps.
(push)
(assert (inv p phase))
(assert (not (= phase 0)))
(assert (or (not (= next-prefix p)) (not (= next-phase phase))))
(check-sat)
(pop)
; 7. No failed or subsequent slot may be observed as initialized.
(push)
(declare-const slot Int)
(assert (inv p phase))
(assert (= phase 2))
(assert (and (<= f slot) (< slot n) (< slot p)))
(check-sat)
(pop)
; Control 1: advance the prefix on the failure edge.
(push)
(assert (inv p phase))
(assert (and (= phase 0) (= p f) (< p n)))
(assert (not (inv (+ p 1) 2)))
(check-sat)
(pop)
; Control 2: fail to advance the live state after a successful instruction.
(push)
(assert (inv p phase))
(assert (and (= phase 0) (< p f)))
(assert (>= (rank p phase) (rank p phase)))
(check-sat)
(pop)
; Control 3: take the normal exit on the first fault.
(push)
(assert (inv p phase))
(assert (and (= phase 0) (= p f) (< p n)))
(assert (not (inv p 1)))
(check-sat)
(pop)

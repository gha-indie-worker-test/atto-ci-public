; Abstract typed subject ledger: arbitrary positive arity, all slots owned.
; A selected arm may transfer at most one slot. No alias or runtime proof.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const p Int)
(declare-const i Int)
(declare-const l Int)
(declare-const m Int)
(declare-const d Int)
(declare-const g Int)
(declare-const pp Int)
(declare-const ii Int)
(declare-const ll Int)
(declare-const mm Int)
(declare-const dd Int)
(declare-const gg Int)
; phase: 0 evaluate, 1 dispatch, 2 clean up, 3 retired.
(define-fun inv ((p Int) (i Int) (l Int) (m Int) (d Int) (g Int)) Bool
  (and (>= n 1) (<= 0 p 3) (<= 0 i n) (>= l 0) (<= 0 m 1)
       (>= d 0) (<= 0 g 1) (= i (+ l m d))
       (=> (= p 0) (and (= l i) (= m 0) (= d 0) (= g 0)))
       (=> (= p 1) (and (= i n) (= l n) (= m 0) (= d 0) (= g 0)))
       (=> (= g 1) (= i n)) (=> (= m 1) (= g 1))
       (=> (= p 3) (= l 0))))
(define-fun same () Bool (and (= ii i) (= ll l) (= mm m) (= dd d) (= gg g)))
(define-fun step () Bool
  (or
    ; Evaluate one component exactly once in the initialized prefix.
    (and (= p 0) (< i n) (= pp 0) (= ii (+ i 1)) (= ll (+ l 1)) (= mm m) (= dd d) (= gg g))
    ; Dispatch only after all component evaluations succeed.
    (and (= p 0) (= i n) (= pp 1) same)
    ; Evaluation failure goes straight to cleanup; no arm selected.
    (and (= p 0) (< i n) (= pp 2) same)
    ; Guard failure preserves ownership and proceeds to another guard.
    (and (= p 1) (= pp 1) same)
    ; Select an arm, then optionally transfer one owned component.
    (and (= p 1) (= pp 2) (= ii i) (= gg 1) (= dd d)
         (or (and (= mm 0) (= ll l)) (and (= mm 1) (= ll (- l 1)))))
    ; Clean up precisely one remaining owned component.
    (and (= p 2) (> l 0) (= pp 2) (= ii i) (= ll (- l 1)) (= mm m) (= dd (+ d 1)) (= gg g))
    ; No retirement while a component remains live.
    (and (= p 2) (= l 0) (= pp 3) same)))
; Initial state satisfies invariant: UNSAT means no counterexample.
(push)
(assert (and (>= n 1) (= p 0) (= i 0) (= l 0) (= m 0) (= d 0) (= g 0)))
(assert (not (inv p i l m d g)))
(check-sat)
(pop)
; Every legal transition preserves invariant for arbitrary n.
(push)
(assert (inv p i l m d g))
(assert step)
(assert (not (inv pp ii ll mm dd gg)))
(check-sat)
(pop)
; A retired state has accounted for every successfully initialized component.
(push)
(assert (inv p i l m d g))
(assert (= p 3))
(assert (not (= i (+ m d))))
(check-sat)
(pop)
; Negative control: dispatch with a partial prefix must be detected (SAT).
(push)
(assert (inv p i l m d g))
(assert (and (= p 0) (< i n) (= pp 1) same))
(assert (not (inv pp ii ll mm dd gg)))
(check-sat)
(pop)
; Negative control: retire with a live component (SAT).
(push)
(assert (inv p i l m d g))
(assert (and (= p 2) (> l 0) (= pp 3) same))
(assert (not (inv pp ii ll mm dd gg)))
(check-sat)
(pop)
; Negative control: count a drop without consuming ownership (SAT).
(push)
(assert (inv p i l m d g))
(assert (and (= p 2) (> l 0) (= pp 2) (= ii i) (= ll l) (= mm m) (= dd (+ d 1)) (= gg g)))
(assert (not (inv pp ii ll mm dd gg)))
(check-sat)
(pop)
; Negative control: transfer before a successful guard (SAT).
(push)
(assert (inv p i l m d g))
(assert (and (= p 1) (= pp 2) (= ii i) (= ll (- l 1)) (= mm 1) (= dd d) (= gg 0)))
(assert (not (inv pp ii ll mm dd gg)))
(check-sat)
(pop)

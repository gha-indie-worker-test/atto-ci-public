; Abstract carrier handshake: acknowledgement is not heap reclamation.
; Atomic actions, one selected generated slice, arbitrary nonnegative loan/weak counts.
(set-logic QF_LIA)
(declare-const entered Bool)
(declare-const control Bool)
(declare-const returned Bool)
(declare-const cleaned Bool)
(declare-const ack Bool)
(declare-const joined Bool)
(declare-const heap Bool)
(declare-const metadata Bool)
(declare-const owner Bool)
(declare-const loans Int)
(declare-const weak Int)
(declare-const a Int)
(assert (and (<= 0 a) (<= a 9)))
; 0 enter, 1 control, 2 return slice, 3 cleanup, 4 ACK, 5 join,
; 6 release loan, 7 destroy heap, 8 drop owner, 9 drop weak.
(define-fun inv ((E Bool) (C Bool) (R Bool) (K Bool) (A Bool) (J Bool)
                 (H Bool) (M Bool) (O Bool) (L Int) (W Int)) Bool
 (and (>= L 0) (>= W 0)
      (=> C E) (=> R E) (=> K (and C R)) (=> A K) (=> J A)
      (=> (not H) (and J (= L 0)))
      (=> (not O) (not H)) (=> (or O (> W 0)) M)))
(define-fun ok () Bool
 (or (and (= a 0) (not entered))
     (and (= a 1) entered (not control))
     (and (= a 2) entered (not returned))
     (and (= a 3) control returned (not cleaned))
     (and (= a 4) cleaned (not ack))
     (and (= a 5) ack (not joined))
     (and (= a 6) (> loans 0))
     (and (= a 7) heap joined (= loans 0))
     (and (= a 8) owner (not heap))
     (and (= a 9) (> weak 0))))
(define-fun hit ((i Int)) Bool (and ok (= a i)))
(define-fun en () Bool (or entered (hit 0)))
(define-fun cn () Bool (or control (hit 1)))
(define-fun rn () Bool (or returned (hit 2)))
(define-fun kn () Bool (or cleaned (hit 3)))
(define-fun an () Bool (or ack (hit 4)))
(define-fun jn () Bool (or joined (hit 5)))
(define-fun hn () Bool (and heap (not (hit 7))))
(define-fun on () Bool (and owner (not (hit 8))))
(define-fun ln () Int (- loans (ite (hit 6) 1 0)))
(define-fun wn () Int (- weak (ite (hit 9) 1 0)))
; Model last-reference release as part of the final owner/weak drop only.
(define-fun mn () Bool (and metadata (not (and (or (hit 8) (hit 9)) (not on) (= wn 0)))))
; Base case includes any preexisting externally retained loan and weak count.
(push) (assert (>= loans 0)) (assert (>= weak 0))
(assert (not (inv false false false false false false true true true loans weak))) (check-sat) (pop)
(assert (inv entered control returned cleaned ack joined heap metadata owner loans weak))
; Inductive preservation for every action.
(push) (assert (not (inv en cn rn kn an jn hn mn on ln wn))) (check-sat) (pop)
; Cleanup cannot precede slice return, ACK cannot precede cleanup, join cannot precede ACK.
(push) (assert (or (and (not cleaned) kn (not returned))
                  (and (not ack) an (not cleaned))
                  (and (not joined) jn (not ack)))) (check-sat) (pop)
; A positive retained loan prevents heap destruction even after join.
(push) (assert heap) (assert (> loans 0)) (assert (not hn)) (check-sat) (pop)
; Weak handle retention keeps metadata live after heap destruction.
(push) (assert metadata) (assert (> wn 0)) (assert (not mn)) (check-sat) (pop)
; Control/return/cleanup/ACK/join cannot implicitly consume external loan or weak credits.
(push) (assert (and (<= 1 a) (<= a 5)))
(assert (or (distinct ln loans) (distinct wn weak))) (check-sat) (pop)
; Final release requires no owner and no weak references.
(push) (assert metadata) (assert (not mn)) (assert (or on (> wn 0))) (check-sat) (pop)
; Nonvacuity: ACK and join coexist with an outstanding loan and live heap.
(push) (assert joined) (assert (> loans 0)) (assert heap) (check-sat) (pop)
; Nonvacuity: heap destruction with weak metadata retained.
(push) (assert (= a 7)) (assert ok) (assert (> weak 0))
(assert (and (not hn) mn)) (check-sat) (pop)
; Nonvacuity: final weak release after owner drops can release metadata.
(push) (assert (= a 9)) (assert ok) (assert (not owner)) (assert (= weak 1))
(assert metadata) (assert (not mn)) (check-sat) (pop)

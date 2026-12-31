; One selected actor Store, arbitrary aggregate other-actor charge, mathematical integers.
; The inductive step assumes atomic transitions, constant slot weight, and accurate drop/completion observations.
; 0 free, 1 reserved, 2 ready/backed, 3 closing/backed, 4 retiring/backed, 5 dropped/unrefunded.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const other Int)
(declare-const weight Int)
(declare-const p Int)
(declare-const busy Bool)
(declare-const avail Int)
(declare-const q Int)
(declare-const busy2 Bool)
(declare-const avail2 Int)
(declare-const op Int)
(declare-const authorized Bool)
(define-fun backed ((phase Int)) Bool (and (<= 2 phase) (<= phase 4)))
(define-fun charge ((phase Int)) Int (ite (= phase 0) 0 weight))
(define-fun inv ((phase Int) (turn Bool) (free Int)) Bool
  (and (<= 0 phase) (<= phase 5) (<= 0 free) (<= free cap)
       (=> turn (backed phase)) (= (+ free other (charge phase)) cap)))
(assert (and (<= 1 cap) (<= cap 9223372036854775807)
             (<= 0 other) (<= other cap) (<= 1 weight) (<= weight cap)))
(define-fun reserve () Bool (and (= op 0) (= p 0) (>= avail weight)))
(define-fun allocate () Bool (and (= op 1) (= p 1)))
(define-fun admit () Bool (and (= op 2) (= p 2) (not busy)))
(define-fun finish () Bool (and (= op 3) busy))
(define-fun close () Bool (and (= op 4) (= p 2)))
(define-fun force () Bool (and (= op 5) (or (= p 1) (= p 2) (= p 3))))
(define-fun teardown () Bool (and (= op 6) (= p 3) (not busy)))
(define-fun dropStore () Bool (and (= op 7) (= p 4) (not busy)))
(define-fun refund () Bool (and (= op 8) (= p 5)))
(define-fun enabled () Bool (and authorized (or reserve allocate admit finish close force teardown dropStore refund)))
(define-fun step () Bool
  (and (= q (ite (not enabled) p
    (ite reserve 1 (ite allocate 2 (ite close 3
    (ite force (ite (= p 1) 5 4) (ite teardown 4
    (ite dropStore 5 (ite refund 0 p)))))))))
    (= busy2 (ite (and enabled admit) true (ite (and enabled finish) false busy)))
    (= avail2 (ite (and enabled reserve) (- avail weight)
              (ite (and enabled refund) (+ avail weight) avail)))))
; Base case: no reservation or in-flight turn.
(push)(assert (not (inv 0 false (- cap other))))(check-sat)(pop)
(assert (inv p busy avail))
(assert step)
; Inductive preservation across arbitrary-length sequential interleavings.
(push)(assert (not (inv q busy2 avail2)))(check-sat)(pop)
; Denial is an exact stutter.
(push)(assert (and (not enabled) (or (distinct p q) (distinct busy busy2) (distinct avail avail2))))(check-sat)(pop)
; No new turn outside Ready.
(push)(assert (and (not busy) busy2 (distinct p 2)))(check-sat)(pop)
; No destruction while an in-flight turn exists.
(push)(assert (and busy (backed p) (not (backed q))))(check-sat)(pop)
; No refund while backing exists.
(push)(assert (and (> avail2 avail) (backed p)))(check-sat)(pop)
; Signed 64-bit accounting sums remain representable.
(push)(assert (or (< avail2 0) (> (+ avail2 other (charge q)) 9223372036854775807)))(check-sat)(pop)
; Nonvacuity: a valid allocation can be admitted at the exact cap.
(push)(assert (and enabled reserve (= avail weight) (= avail2 0)))(check-sat)(pop)
; Mutant controls: each bad alternative is feasible and violates the invariant or safety rule.
(push)(assert (and (= p 4) busy (not (inv 5 busy avail))))(check-sat)(pop)
(push)(assert (and (backed p) (not (inv p busy (+ avail weight)))))(check-sat)(pop)
(push)(assert (and (= p 3) (not busy)))(check-sat)(pop)
(push)(assert (and (= p 0) (< avail weight) (not (inv 1 false (- avail weight)))))(check-sat)(pop)

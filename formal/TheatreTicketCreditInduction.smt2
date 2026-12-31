; Abstract arbitrary nonnegative integer capacity, free credit and outstanding debt.
; Each recipient has its own independent ledger. This does not prove runtime linearizability.
(set-logic QF_LIA)
(declare-const C Int)
(declare-const F Int)
(declare-const D Int)
(declare-const k Int)
(assert (and (>= C 0) (>= F 0) (>= D 0) (= (+ F D) C) (> k 0)))
; Base state
(push)
(assert (not (and (>= C 0) (= (+ C 0) C))))
(check-sat)
(pop)
; Reserve k credits, bounded by free capacity.
(push)
(assert (<= k F))
(assert (not (and (>= (- F k) 0) (>= (+ D k) 0) (= (+ (- F k) (+ D k)) C))))
(check-sat)
(pop)
; Refund k outstanding credits (cancel or settle).
(push)
(assert (<= k D))
(assert (not (and (>= (+ F k) 0) (>= (- D k) 0) (= (+ (+ F k) (- D k)) C))))
(check-sat)
(pop)
; Negative: leaked refund.
(push)
(assert (<= k D))
(assert (not (= (+ F (- D k)) C)))
(check-sat)
(pop)
; Negative: duplicate credit without matching debt reduction.
(push)
(assert (not (= (+ (+ F k) D) C)))
(check-sat)
(pop)
; Negative: over-admission without sufficient free credit.
(push)
(assert (> k F))
(assert (< (- F k) 0))
(check-sat)
(pop)
; Drain rank R = D + P (P = count of uncommitted reservations).
(declare-const P Int)
(assert (>= P 0))
; Cancel removes one reservation and its positive debt.
(push)
(assert (and (> P 0) (<= k D)))
(assert (not (and (>= (+ (- D k) (- P 1)) 0) (< (+ (- D k) (- P 1)) (+ D P)))))
(check-sat)
(pop)
; Settle releases positive debt while preserving P.
(push)
(assert (<= k D))
(assert (not (and (>= (+ (- D k) P) 0) (< (+ (- D k) P) (+ D P)))))
(check-sat)
(pop)
; Negative: cleanup with no progress.
(push)
(assert (not (< (+ D P) (+ D P))))
(check-sat)
(pop)

; Arbitrary-length abstract scan. A mismatching quote followed by a maximal
; pipe run can be skipped because no interior character is a quote.
; Assumes run-end and exact-delimiter predicates supplied by the lexer.
(set-logic AUFLIA)
(declare-const size Int)
(declare-const pos Int)
(declare-const next Int)
(declare-const first Int)
(declare-fun quote (Int) Bool)
(declare-fun pipe (Int) Bool)
(declare-fun close (Int) Bool)
(assert (and (<= 0 pos) (< pos size) (< pos next) (<= next size)))
(assert (and (<= pos first) (<= first size)))
(assert (forall ((i Int)) (=> (close i) (quote i))))
(assert (forall ((i Int)) (=> (pipe i) (not (quote i)))))
; first denotes the earliest delimiter or the end sentinel.
(assert (=> (< first size) (close first)))
(assert (not (close pos)))
(assert (forall ((i Int)) (=> (and (< pos i) (< i next)) (pipe i))))
; The next step cannot pass the first valid close.
(push)
(assert (> next first))
(check-sat)
(pop)
; The natural-number remaining-length variant strictly decreases.
(push)
(assert (not (and (<= 0 (- size next)) (< (- size next) (- size pos)))))
(check-sat)
(pop)
; No skipped position can be an actual close.
(push)
(declare-const skipped Int)
(assert (and (<= pos skipped) (< skipped next) (close skipped)))
(check-sat)
(pop)
; A mutant jumping one extra character may pass a valid close at next.
(push)
(assert (< next size))
(assert (= first next))
(assert (> (+ next 1) first))
(check-sat)
(pop)

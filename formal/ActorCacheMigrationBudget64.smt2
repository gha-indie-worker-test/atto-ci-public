; Mathematical abstraction of source charge, destination staging and physical drain.
; Units are positive unsigned 64-bit logical reservation quantities.
(set-logic QF_LIA)
(declare-const source Int)
(declare-const destination Int)
(declare-const source_limit Int)
(declare-const destination_limit Int)
(declare-const amount Int)
(define-fun max_u64 () Int 18446744073709551615)
(define-fun valid () Bool (and (> amount 0) (<= amount source) (<= source source_limit) (<= source_limit max_u64) (<= 0 destination) (<= destination destination_limit) (<= destination_limit max_u64)))
(define-fun prepare () Bool (and valid (<= amount (- destination_limit destination))))
(define-fun staged () Int (+ destination amount))
; Preparing preserves the source charge and cannot overbook the destination.
(push)
(assert (and prepare (or (> staged destination_limit) (> staged max_u64) (< staged destination))))
(check-sat)
(pop)
; Discarding a prepared destination reverses exactly its charge.
(push)
(assert (and prepare (or (< (- staged amount) 0) (distinct (- staged amount) destination))))
(check-sat)
(pop)
; After source destruction, the guarded refund fits the original source budget.
(push)
(assert (and prepare (or (< (- source amount) 0) (> (- source amount) source_limit))))
(check-sat)
(pop)
; The final total equals the original total after a completed move.
(push)
(assert (and prepare (distinct (+ (- source amount) staged) (+ source destination))))
(check-sat)
(pop)
; Premature refund loses accounting for source memory still awaiting drain.
(push)
(assert (and prepare (< (+ (- source amount) staged) (+ source staged))))
(check-sat)
(pop)
; A full-width destination reservation remains possible.
(push)
(assert (and prepare (= amount max_u64) (= staged max_u64)))
(check-sat)
(pop)

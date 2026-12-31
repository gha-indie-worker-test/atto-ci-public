; Abstract SC ordering and successful-build observation obligations.
; Unbounded integer times and ticket epochs, one selected old-side reader.
; This is NOT a C++/Rust weak-memory axiomatization or implementation proof.
(set-logic QF_LIA)
(declare-const announce Int)
(declare-const select_old Int)
(declare-const flip Int)
(declare-const observe Int)
(declare-const check Int)
(declare-const repair Int)
(declare-const retire Int)
(declare-const ticket Int)
(declare-const seen Int)
(declare-const checked Int)
; Assume writer's SC scan occurs after publication, and ticket values
; are stable until physical retirement, then strictly advance (no ABA).
(assert (and (< announce select_old) (< select_old flip)
             (< flip observe) (<= observe check) (< check repair)
             (< select_old retire) (>= ticket 1) (= (mod ticket 2) 1)
             (ite (< observe retire) (= seen ticket) (> seen ticket))
             (ite (< check retire) (= checked ticket) (> checked ticket))))
(define-fun safe_advance () Bool (or (= (mod seen 2) 0) (not (= checked seen))))
; Old-side copy spanning repair contradicts the actual cursor-advance test.
(push)
(assert safe_advance)
(assert (< repair retire))
(check-sat) ; unsat
(pop)
; Mutant: advance without waiting for the same odd ticket.
(push)
(assert (< repair retire))
(check-sat) ; sat
(pop)
; Positive control: retired idle reader has an even ticket.
(push)
(assert safe_advance)
(assert (< retire observe))
(assert (= seen (+ ticket 1)))
(assert (= checked seen))
(check-sat) ; sat
(pop)
; A changed odd ticket after retirement/reuse also permits cursor advance.
(push)
(assert safe_advance)
(assert (< observe retire))
(assert (< retire check))
(assert (= seen ticket))
(assert (= checked (+ ticket 2)))
(check-sat) ; sat
(pop)
; Observation abstract step: successful compiler transaction updates both
; cache-generation and detached receipt after validation, failed attempt
; changes neither. Counts are arbitrary bounded partition totals.
(declare-const generation Int)
(declare-const cache Int)
(declare-const compiled Int)
(declare-const reused Int)
(declare-const partitions Int)
(declare-const next_compiled Int)
(declare-const next_reused Int)
(declare-const next_partitions Int)
(declare-const ok Bool)
(declare-const next_generation Int)
(declare-const next_cache Int)
(declare-const receipt_compiled Int)
(declare-const receipt_reused Int)
(declare-const receipt_partitions Int)
(declare-const retained Int)
(declare-const next_retained Int)
(declare-const receipt_retained Int)
(define-fun max_revision () Int 18446744073709551615)
(assert (and (<= 0 generation) (<= generation max_revision) (= cache generation)
             (<= 0 compiled) (<= 0 reused) (= partitions (+ compiled reused))
             (<= 0 next_compiled) (<= 0 next_reused) (= next_partitions (+ next_compiled next_reused))
             (or (= retained 0) (= retained 1))
             (or (= next_retained 0) (= next_retained 1))))
(define-fun admitted () Bool (and ok (< generation max_revision)))
(define-fun correct_receipt () Bool
  (and (= next_cache (ite admitted (+ cache 1) cache))
       (= next_generation (ite admitted (+ generation 1) generation))
       (= receipt_compiled (ite admitted next_compiled compiled))
       (= receipt_reused (ite admitted next_reused reused))
       (= receipt_partitions (ite admitted next_partitions partitions))
       (= receipt_retained (ite admitted next_retained retained))))
; Successful-build generation agrees with cache commit sequence.
(push)
(assert correct_receipt)
(assert (not (= next_generation next_cache)))
(check-sat) ; unsat
(pop)
; Failure leaves all previously observable fields unchanged.
(push)
(assert correct_receipt)
(assert (not ok))
(assert (or (not (= generation next_generation)) (not (= compiled receipt_compiled))
  (not (= reused receipt_reused)) (not (= partitions receipt_partitions))
  (not (= retained receipt_retained))))
(check-sat) ; unsat
(pop)
; Published receipt conserves partition counts and canonical retention.
(push)
(assert correct_receipt)
(assert (or (not (= receipt_partitions (+ receipt_compiled receipt_reused)))
  (< receipt_compiled 0) (< receipt_reused 0)
  (not (or (= receipt_retained 0) (= receipt_retained 1)))))
(check-sat) ; unsat
(pop)
; Exhaustion cannot wrap or advance.
(push)
(assert correct_receipt)
(assert (= generation max_revision))
(assert (not (= next_generation generation)))
(check-sat) ; unsat
(pop)
; Positive admitted edit (nonzero compile/reuse).
(push)
(assert correct_receipt)
(assert ok)
(assert (= generation 7))
(assert (= next_compiled 1))
(assert (= next_reused 3))
(assert (= next_generation 8))
(assert (= receipt_partitions 4))
(check-sat) ; sat
(pop)
; Mutant: publish candidate before the trusted validator accepts it.
(push)
(assert (not ok))
(assert (< generation max_revision))
(assert (= next_cache cache))
(assert (= next_generation (+ generation 1)))
(assert (not (= next_generation next_cache)))
(check-sat) ; sat
(pop)
; Mutant: wrap revision even though the cache does not advance.
(push)
(assert (= generation max_revision))
(assert (= next_cache cache))
(assert (= next_generation 0))
(assert (not (= next_generation next_cache)))
(check-sat) ; sat
(pop)

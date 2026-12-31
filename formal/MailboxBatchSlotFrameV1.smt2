; Two distinct physical slots; each is free (0), staged (1), or queued (2).
; Serialized transaction, with independent per-slot generation; no concrete runtime refinement.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const ga Int)
(declare-const gb Int)
(declare-const cap Int)
(declare-const target Int)
(declare-const op Int)
(declare-const receipt-slot Int)
(declare-const receipt-gen Int)
(define-fun charge ((p Int)) Int (ite (= p 0) 0 1))
(define-fun valid ((x Int)(y Int)(gx Int)(gy Int)) Bool
 (and (<= 0 x 2) (<= 0 y 2) (<= 0 gx) (<= 0 gy) (<= (+ (charge x) (charge y)) cap)))
(assert (and (<= 1 cap 2) (<= 0 target 1) (<= 0 receipt-slot 1) (<= 0 op 3)))
(assert (valid a b ga gb))
(define-fun p () Int (ite (= target 0) a b))
(define-fun g () Int (ite (= target 0) ga gb))
; stage one free slot, commit all staged, abort all staged, consume one queued slot.
(define-fun stage () Bool (and (= op 0) (= p 0) (< (+ (charge a) (charge b)) cap)))
(define-fun consume () Bool (and (= op 3) (= p 2) (= target receipt-slot) (= g receipt-gen)))
(define-fun next ((x Int)(idx Int)) Int
 (ite (and stage (= idx target)) 1
 (ite (and (= op 1) (= x 1)) 2
 (ite (or (and (= op 2) (= x 1)) (and consume (= idx target))) 0 x))))
(define-fun gen-next ((x Int)(gx Int)(idx Int)) Int
 (+ gx (ite (or (and (= op 2) (= x 1)) (and consume (= idx target))) 1 0)))
(define-fun an () Int (next a 0))
(define-fun bn () Int (next b 1))
(define-fun gan () Int (gen-next a ga 0))
(define-fun gbn () Int (gen-next b gb 1))
; initial / induction
(push) (assert (not (valid 0 0 0 0))) (check-sat) (pop)
(push) (assert (not (valid an bn gan gbn))) (check-sat) (pop)
; abort cannot erase any previously queued slot or change its generation
(push) (assert (= op 2)) (assert (= a 2)) (assert (or (distinct an a) (distinct gan ga))) (check-sat) (pop)
; abort releases every staged slot and advances identity
(push) (assert (= op 2)) (assert (= a 1)) (assert (or (distinct an 0) (distinct gan (+ ga 1)))) (check-sat) (pop)
; commit publishes all staged slots without changing physical charge
(push) (assert (= op 1)) (assert (or (= an 1) (= bn 1) (distinct (+ (charge an) (charge bn)) (+ (charge a) (charge b))))) (check-sat) (pop)
; wrong slot or generation cannot consume
(push) (assert (= op 3)) (assert (or (distinct target receipt-slot) (distinct g receipt-gen))) (assert (or (distinct an a) (distinct bn b) (distinct gan ga) (distinct gbn gb))) (check-sat) (pop)
; staging cannot mutate another occupied slot
(push) (assert stage) (assert (= target 0)) (assert (or (distinct bn b) (distinct gbn gb))) (check-sat) (pop)
; full capacity denies stage
(push) (assert (= (+ (charge a) (charge b)) cap)) (assert stage) (check-sat) (pop)
; staged slot cannot be consumed
(push) (assert (= p 1)) (assert consume) (check-sat) (pop)
; abort with one queued and one staged is possible
(push) (assert (= op 2)) (assert (= a 2)) (assert (= b 1)) (assert (= an 2)) (assert (= bn 0)) (check-sat) (pop)
; mutant clearing queued slot on abort disagrees with frame
(push) (assert (= op 2)) (assert (= a 2)) (assert (= b 1)) (assert (distinct an 0)) (check-sat) (pop)
; mutant accepting a wrong-slot receipt with matching generation disagrees with correct frame
(push) (assert (= op 3)) (assert (= p 2)) (assert (distinct target receipt-slot)) (assert (= g receipt-gen)) (assert (distinct (ite (= target 0) an bn) 0)) (check-sat) (pop)

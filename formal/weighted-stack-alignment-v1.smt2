; Abstract weighted stack composition for synchronous guest calls.
; Frame inputs are independently established machine bounds, not logical payloads.
; Fixed 16-byte alignment is illustrative of a selected target ABI.
(set-logic QF_LIA)
(declare-const frame Int)
(declare-const arg_peak Int)
(declare-const call_peak Int)
(declare-const arg_edge Int)
(declare-const call_edge Int)
(declare-const actual_frame Int)
(declare-const actual_arg Int)
(declare-const actual_call Int)
(declare-const budget Int)
(define-fun max2 ((a Int) (b Int)) Int (ite (>= a b) a b))
(define-fun align16 ((n Int)) Int (* 16 (div (+ n 15) 16)))
(define-fun valid () Bool
  (and (<= 0 actual_frame) (<= actual_frame (align16 frame)) (<= 0 frame)
       (<= 0 actual_arg) (<= actual_arg arg_peak)
       (<= 0 actual_call) (<= actual_call call_peak)
       (<= 0 arg_edge) (<= 0 call_edge) (<= 0 budget)))
(define-fun bound () Int
  (+ (align16 frame) (max2 (+ arg_edge arg_peak) (+ call_edge call_peak))))
(define-fun observed () Int
  (+ actual_frame (max2 (+ arg_edge actual_arg) (+ call_edge actual_call))))
; 1. Alignment rounds up.
(push) (assert valid) (assert (< (align16 frame) frame)) (check-sat) (pop)
; 2. Alignment padding is less than 16 bytes.
(push) (assert valid) (assert (>= (- (align16 frame) frame) 16)) (check-sat) (pop)
; 3. Aligned bound is a multiple of 16.
(push) (assert valid) (assert (not (= (mod (align16 frame) 16) 0))) (check-sat) (pop)
; 4. Parent plus maximum of sequential child phases bounds the peak.
(push) (assert valid) (assert (> observed bound)) (check-sat) (pop)
; 5. Admission against that bound preserves the budget.
(push) (assert valid) (assert (<= bound budget)) (assert (> observed budget)) (check-sat) (pop)
; 6. At exact measured frame and child bounds, composition is exact.
(push) (assert valid) (assert (= actual_frame (align16 frame)))
(assert (= actual_arg arg_peak)) (assert (= actual_call call_peak))
(assert (not (= observed bound))) (check-sat) (pop)
; 7. Counting only the current frame can miss a child peak.
(push) (assert valid) (assert (> observed (align16 frame))) (check-sat) (pop)
; 8. Omitting edge overhead can underestimate the peak.
(push) (assert valid)
(assert (> observed (+ (align16 frame) (max2 arg_peak call_peak)))) (check-sat) (pop)

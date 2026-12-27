; Abstract size and i64 sign arithmetic of the detached renderer.
; Not a C memory model, pointer alias, or implementation-refinement proof.
(set-logic ALL)
(declare-const path Int)
(declare-const line Int)
(declare-const col Int)
(declare-const expr Int)
(declare-const slash Int)
(declare-const digits Int)
(declare-const negative Int)
(declare-const capacity Int)
(define-fun bounds () Bool
  (and (<= 1 path) (<= path 127) (<= 1 line) (<= line 10)
       (<= 1 col) (<= col 10) (<= 1 expr) (<= expr 511)
       (<= 0 slash) (<= slash expr) (<= 1 digits) (<= digits 19)
       (<= 0 negative) (<= negative 1)))
(define-fun total () Int (+ 5 path line col 4 expr slash digits negative))
; All valid abstract integer record lengths fit the declared cap.
(push)
(assert bounds)
(assert (> total 1198))
(check-sat) ; UNSAT
(pop)
; Tightness: the maximum is attainable in the length abstraction.
(push)
(assert bounds)
(assert (= total 1198))
(check-sat) ; SAT
(pop)
; Mutation: forgetting doubled backslashes permits an undersized buffer.
(push)
(assert bounds)
(assert (= capacity (- total slash)))
(assert (> total capacity))
(check-sat) ; SAT
(pop)
; Mutation: omitting one separator from the required length is unsafe.
(push)
(assert bounds)
(assert (= capacity (- total 1)))
(assert (> total capacity))
(check-sat) ; SAT
(pop)
; Prefix lengths are nonnegative, so no write prefix can exceed checked size.
(declare-const prefix Int)
(declare-const suffix Int)
(push)
(assert bounds)
(assert (and (<= 0 prefix) (<= 0 suffix) (= (+ prefix suffix) total) (<= total capacity)))
(assert (> prefix capacity))
(check-sat) ; UNSAT
(pop)
; Location-only length is at most 152 bytes.
(push)
(assert bounds)
(assert (> (+ 5 path line col) 152))
(check-sat) ; UNSAT
(pop)
(declare-const bits (_ BitVec 64))
(define-fun neg () Bool (= ((_ extract 63 63) bits) #b1))
(define-fun magnitude () (_ BitVec 64) (ite neg (bvneg bits) bits))
; Positive signed representation never exceeds the signed maximum.
(push)
(assert (not neg))
(assert (bvugt magnitude #x7fffffffffffffff))
(check-sat) ; UNSAT
(pop)
; Negative magnitude is unsigned, positive, and at most 2^63.
(push)
(assert neg)
(assert (or (= magnitude #x0000000000000000) (bvugt magnitude #x8000000000000000)))
(check-sat) ; UNSAT
(pop)
; Sign + magnitude reconstructs the original two's-complement word.
(push)
(assert (not (= bits (ite neg (bvneg magnitude) magnitude))))
(check-sat) ; UNSAT
(pop)
; Mutation: signed positive-magnitude bound rejects INT64_MIN.
(push)
(assert neg)
(assert (bvugt magnitude #x7fffffffffffffff))
(check-sat) ; SAT
(pop)

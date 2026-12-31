; SysV AMD64 model. Six integer registers, then consecutive stack slots.
; One or two homogeneous u64 aggregates, no hidden arguments or padding.
; The model checks the classifier equations, not compiler-generated code.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const width Int)
(declare-const i Int)
(assert (and (<= 0 n) (<= n 9) (<= 2 width) (<= width 8)
             (<= 0 i) (< i width)))
; Reference allocator reserves a whole eligible aggregate or rolls back.
(define-fun free () Int (ite (< n 6) (- 6 n) 0))
(define-fun spills () Int (ite (> n 6) (- n 6) 0))
(define-fun regA () Bool (and (<= width 2) (>= free width)))
(define-fun remaining () Int (ite regA (- free width) free))
(define-fun regB () Bool (and (<= width 2) (>= remaining width)))
(define-fun tail () Int (+ 6 spills))
(define-fun refA () Int (ite regA (- 6 free) tail))
(define-fun refB () Int (ite regB (- 6 remaining) (+ tail (ite regA 0 width))))
; Candidate rules used by DirectPair.hpp. Stack location 6 means RSP+8.
(define-fun stackA () Bool (or (> width 2) (> n 4)))
(define-fun stackB () Bool (or (> width 2) (> n 2)))
(define-fun base () Int (ite (> n 6) n 6))
(define-fun a () Int (ite stackA base n))
(define-fun b () Int (ite stackB (+ base (ite stackA width 0)) (+ n width)))
; Witness all placement classes.
(push 1)
(assert (and regA regB))
(check-sat) ; sat
(pop 1)
(push 1)
(assert (and regA (not regB)))
(check-sat) ; sat
(pop 1)
(push 1)
(assert (and (= width 8) (= n 9) (= i 7)))
(check-sat) ; sat
(pop 1)
; Location mismatch, overlap, split, or incorrect access bounds.
(push 1)
(assert (or (distinct a refA) (distinct b refB)
            (= stackA regA) (= stackB regB)
            (< a n) (< b (+ a width))
            (and (< a 6) (>= (+ a i) 6))
            (and (< b 6) (>= (+ b i) 6))
            (and stackB (>= (+ b i) (+ tail (ite regA 0 width) width)))))
(check-sat) ; unsat
(pop 1)
; A size-blind allocator has a counterexample even with free registers.
(push 1)
(assert (and (= n 0) (= width 3) (distinct n refA)))
(check-sat) ; sat
(pop 1)

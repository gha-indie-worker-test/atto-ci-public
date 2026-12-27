; Exact unsigned 64-bit arithmetic encoded as bounded integers, not bit-blasted.
; Atomic transition model only: no compiler, concurrency or runtime refinement.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const live Int)
(declare-const a Int)
(declare-const b Int)
(declare-const epoch Int)
(declare-const expected Int)
(declare-const authorized Bool)
(declare-const compatible Bool)
(define-fun modulus () Int 18446744073709551616)
(define-fun max64 () Int (- modulus 1))
(define-fun u64 ((x Int)) Bool (and (<= 0 x) (< x modulus)))
(assert (and (u64 cap) (u64 live) (u64 a) (u64 b) (u64 epoch) (u64 expected)))
; One wrap suffices for two operands each in [0, 2^64-1].
(define-fun add64 ((x Int) (y Int)) Int (ite (>= (+ x y) modulus) (- (+ x y) modulus) (+ x y)))
(define-fun sub64 ((x Int) (y Int)) Int (ite (< x y) (+ (- x y) modulus) (- x y)))
(define-fun total () Int (+ live a b))
(define-fun math-room () Bool (<= total cap))
(define-fun machine-room () Bool (and (<= live cap) (<= a (sub64 cap live)) (<= b (sub64 (sub64 cap live) a))))
(define-fun admit () Bool (and authorized compatible (= epoch expected) (< epoch max64) machine-room))
(define-fun next-live () Int (ite admit (add64 live (add64 a b)) live))
(define-fun next-epoch () Int (ite admit (add64 epoch 1) epoch))
; Universal over every unsigned input, including malformed live > cap.
(push) (assert (xor math-room machine-room)) (check-sat) (pop)
(push) (assert (and admit (not (= next-live total)))) (check-sat) (pop)
(push) (assert (and admit (or (> next-live cap) (<= next-epoch epoch) (not (u64 next-epoch))))) (check-sat) (pop)
(push) (assert (and (not admit) (or (not (= live next-live)) (not (= epoch next-epoch))))) (check-sat) (pop)
; Nonvacuity: full capacity and both nonzero costs.
(push) (assert (and admit (= total cap) (> a 0) (> b 0))) (check-sat) (pop)
; Mutants: wrapped sum, independent cost checks, missing live bound.
(push) (assert (and (<= (add64 live (add64 a b)) cap) (not math-room))) (check-sat) (pop)
(push) (assert (and (<= live cap) (<= a (sub64 cap live)) (<= b (sub64 cap live)) (not math-room))) (check-sat) (pop)
(push) (assert (and (<= a (sub64 cap live)) (<= b (sub64 (sub64 cap live) a)) (not math-room))) (check-sat) (pop)
; After successful atomic commit the same expected epoch cannot admit again.
(define-fun second-admit () Bool (and authorized compatible (= next-epoch expected) (< next-epoch max64)))
(push) (assert (and admit second-admit)) (check-sat) (pop)
; Stale-snapshot mutant accepts a second epoch check.
(push) (assert (and admit (= epoch expected) (not (= next-epoch expected)))) (check-sat) (pop)

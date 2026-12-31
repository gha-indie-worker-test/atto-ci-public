; Abstract signed product representability and selected checked multiplication
; identities. Not a proof of a particular compiler's multiplication lowering.
(set-logic QF_BV)
(declare-const p (_ BitVec 128))
(declare-const x (_ BitVec 64))
(define-fun lo ((v (_ BitVec 128))) (_ BitVec 64) ((_ extract 63 0) v))
(define-fun hi ((v (_ BitVec 128))) (_ BitVec 64) ((_ extract 127 64) v))
(define-fun fits-range ((v (_ BitVec 128))) Bool
 (and (bvsge v #xffffffffffffffff8000000000000000)
      (bvsle v #x00000000000000007fffffffffffffff)))
(define-fun fits-high ((v (_ BitVec 128))) Bool
 (= (hi v) (ite (= ((_ extract 63 63) (lo v)) #b1)
                   #xffffffffffffffff #x0000000000000000)))
; Independent range and upper-word sign-extension criteria for ANY exact wide result.
(push) (assert (distinct (fits-range p) (fits-high p))) (check-sat) (pop)
(push) (assert (fits-high p)) (assert (distinct p ((_ sign_extend 64) (lo p)))) (check-sat) (pop)
; Exact checked multiply by -1, including the singular minimum trap.
(define-fun neg-wide () (_ BitVec 128) (bvneg ((_ sign_extend 64) x)))
(push) (assert (distinct (fits-range neg-wide) (distinct x #x8000000000000000))) (check-sat) (pop)
; Exact multiply by 2 is a left shift; fit iff the top two input bits agree.
(define-fun twice () (_ BitVec 128) (bvshl ((_ sign_extend 64) x) (_ bv1 128)))
(push) (assert (distinct (fits-range twice) (= ((_ extract 63 63) x) ((_ extract 62 62) x)))) (check-sat) (pop)
(push) (assert (fits-range twice)) (assert (distinct (lo twice) (bvadd x x))) (check-sat) (pop)
; Nonvacuity and omission mutant witnesses: a nonzero high word can be valid
; for a negative result, and a zero high word can still exceed signed max.
(push) (assert (fits-range p)) (assert (distinct (hi p) #x0000000000000000)) (check-sat) (pop)
(push) (assert (not (fits-range p))) (assert (= (hi p) #x0000000000000000)) (check-sat) (pop)
; Double negation of MIN must trap at the first call, despite exact final MIN.
(push) (assert (not (fits-range neg-wide))) (assert (fits-range (bvneg neg-wide))) (check-sat) (pop)

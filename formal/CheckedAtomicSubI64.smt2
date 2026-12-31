; Sequentially consistent checked subtraction attempt, abstract bit-vector model.
; No weak-memory, compiler, runtime, or progress refinement claim.
(set-logic QF_BV)
(set-option :timeout 10000)
(declare-const observed (_ BitVec 64))
(declare-const current (_ BitVec 64))
(declare-const delta (_ BitVec 64))
(define-fun diff () (_ BitVec 64) (bvsub observed delta))
(define-fun wide () (_ BitVec 65) (bvsub ((_ sign_extend 1) observed) ((_ sign_extend 1) delta)))
(define-fun overflow () Bool
  (and (distinct ((_ extract 63 63) observed) ((_ extract 63 63) delta))
       (distinct ((_ extract 63 63) observed) ((_ extract 63 63) diff))))
(define-fun success () Bool (and (not overflow) (= current observed)))
(define-fun retry () Bool (and (not overflow) (distinct current observed)))
(define-fun next-cell () (_ BitVec 64) (ite success diff current))
; Full-width equivalence to independent 65-bit subtraction.
(echo "sub_overflow_equivalence")
(push)(assert (distinct overflow (distinct wide ((_ sign_extend 1) diff))))(check-sat)(pop)
(echo "sub_success_exact")
(push)(assert success)(assert (distinct ((_ sign_extend 1) next-cell) wide))(check-sat)(pop)
(echo "sub_overflow_no_publication")
(push)(assert overflow)(assert (distinct next-cell current))(check-sat)(pop)
(echo "sub_retry_no_publication")
(push)(assert retry)(assert (distinct next-cell current))(check-sat)(pop)
; MIN cannot be negated in i64, but MIN minus MIN is valid and equals zero.
(echo "sub_min_self_exact")
(push)(assert (= observed #x8000000000000000))(assert (= delta observed))(assert (= current observed))
(assert (or (not success) (distinct next-cell #x0000000000000000)))(check-sat)(pop)
; 0 - MIN overflows; fail closed even when CAS would match.
(echo "sub_zero_minus_min_rejected")
(push)(assert (= observed #x0000000000000000))(assert (= delta #x8000000000000000))(assert (= current observed))
(assert (or (not overflow) (distinct next-cell current)))(check-sat)(pop)
; Valid MIN delta must not be rejected solely because negation is impossible.
(echo "sub_min_delta_valid_cover")
(push)(assert (= delta #x8000000000000000))(assert success)(assert (distinct observed delta))(check-sat)(pop)
; Counterexamples to unchecked wrapping, addition sign guard and negation-first rejection.
(echo "sub_unchecked_wrap_mutant")
(push)(assert overflow)(assert (= observed current))(assert (distinct diff current))(check-sat)(pop)
(echo "sub_addition_guard_mutant")
(push)(assert (distinct overflow (and (= ((_ extract 63 63) observed) ((_ extract 63 63) delta))
 (distinct ((_ extract 63 63) observed) ((_ extract 63 63) diff)))))(check-sat)(pop)
(echo "sub_negate_first_mutant")
(push)(assert (= delta #x8000000000000000))(assert success)(check-sat)(pop)

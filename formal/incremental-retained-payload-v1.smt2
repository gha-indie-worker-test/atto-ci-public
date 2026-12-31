; Abstract single-generation retained-payload admission, not total heap accounting.
; Three unsigned 64-bit components represent already-measured payload bytes.
; Empty payload is not a valid generation. Failed builds preserve prior state;
; successful over-budget builds return their output but retain no generation.
(set-logic QF_BV)
(declare-const budget (_ BitVec 64))
(declare-const old (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const success Bool)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun total () (_ BitVec 64) (bvadd (bvadd a b) c))
(define-fun wide () (_ BitVec 66) (bvadd (bvadd ((_ zero_extend 2) a) ((_ zero_extend 2) b)) ((_ zero_extend 2) c)))
(define-fun nonempty () Bool (or (distinct a zero) (distinct b zero) (distinct c zero)))
(define-fun admit () Bool (and nonempty (bvule a budget) (bvule b (bvsub budget a)) (bvule c (bvsub (bvsub budget a) b))))
(define-fun math-admit () Bool (and nonempty (bvule wide ((_ zero_extend 2) budget))))
(define-fun next () (_ BitVec 64) (ite success (ite admit total zero) old))
(assert (bvule budget #x0000000000400000))
(assert (bvule old budget))
; 1 guarded subtraction is equivalent to a widened mathematical total.
(push)(assert (distinct admit math-admit))(check-sat)(pop)
; 2 admitted sum is nonzero and does not wrap.
(push)(assert admit)(assert (or (= total zero) (distinct ((_ zero_extend 2) total) wide)))(check-sat)(pop)
; 3 inductive budget preservation.
(push)(assert (bvugt next budget))(check-sat)(pop)
; 4 zero budget retains no generation.
(push)(assert (= budget zero))(assert (distinct next zero))(check-sat)(pop)
; 5 failed build is a stuttering transition.
(push)(assert (not success))(assert (distinct next old))(check-sat)(pop)
; 6 successful oversized or empty candidate cannot preserve stale retention.
(push)(assert success)(assert (not admit))(assert (distinct next zero))(check-sat)(pop)
; 7 successful admitted candidate retains exactly its measured payload.
(push)(assert success)(assert admit)(assert (distinct next total))(check-sat)(pop)
; Mutants: wrapped sum admission, independent per-component checks,
; retaining stale generation after over-budget success, clearing on failure.
(push)(assert nonempty)(assert (bvule total budget))(assert (not math-admit))(check-sat)(pop)
(push)(assert nonempty)(assert (bvule a budget))(assert (bvule b budget))(assert (bvule c budget))(assert (not admit))(check-sat)(pop)
(push)(assert success)(assert (not admit))(assert (distinct old next))(check-sat)(pop)
(push)(assert (not success))(assert (distinct old zero))(assert (distinct next zero))(check-sat)(pop)
; Positive control: exact cap is attainable and retained.
(push)(assert success)(assert (distinct budget zero))(assert admit)(assert (= next budget))(check-sat)(pop)

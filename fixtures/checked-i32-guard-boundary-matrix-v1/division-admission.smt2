; Checked i32 division/remainder admission contract.
; This proves guards for a trapping signed division profile; remainder
; deliberately uses the same guard, a policy choice rather than a Wasm claim.
; Expected: unsat unsat sat sat sat unsat.
(set-logic QF_BV)
(set-option :timeout 10000)
(declare-const x (_ BitVec 32))
(declare-const y (_ BitVec 32))
(define-fun zero () (_ BitVec 32) #x00000000)
(define-fun min () (_ BitVec 32) #x80000000)
(define-fun minus-one () (_ BitVec 32) #xffffffff)
(define-fun exceptional () Bool (and (= x min) (= y minus-one)))
(define-fun admit () Bool (and (not (= y zero)) (not exceptional)))
; No zero denominator or signed overflow on admitted inputs.
(push)
(assert (and admit (or (= y zero) exceptional)))
(check-sat)
(pop)
; No other pair is rejected.
(push)
(assert (and (not admit) (not (= y zero)) (not exceptional)))
(check-sat)
(pop)
; Dropping the zero check permits a zero denominator.
(push)
(assert (and (not exceptional) (= y zero)))
(check-sat)
(pop)
; Dropping the overflow check admits the exceptional pair.
(push)
(assert (and (not (= y zero)) exceptional))
(check-sat)
(pop)
; An over-broad minimum rejection loses a valid pair.
(push)
(assert (and (= x min) (= y #x00000001) admit))
(check-sat)
(pop)
; For the exceptional pair, 64-bit mathematical quotient does not fit i32.
(push)
(assert exceptional)
(assert (= (bvsdiv ((_ sign_extend 32) x) ((_ sign_extend 32) y))
           ((_ sign_extend 32) (bvsdiv x y))))
(check-sat)
(pop)

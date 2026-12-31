; Abstract closed arithmetic control/record contract. Not an IR extractor.
; Three already-classified operand/operation outcomes, arbitrary 64-bit values.
; 0=success, 1=overflow, 2=zero divisor. 3 is invalid.
(set-logic QF_BV)
(set-option :timeout 10000)
(declare-const l (_ BitVec 2))
(declare-const r (_ BitVec 2))
(declare-const op (_ BitVec 2))
(declare-const value (_ BitVec 64))
(define-fun admitted ((s (_ BitVec 2))) Bool (bvule s #b10))
(assert (and (admitted l) (admitted r) (admitted op)))
; CFG edges: right child only after left success; operation only after both.
(define-fun right-runs () Bool (= l #b00))
(define-fun op-runs () Bool (and right-runs (= r #b00)))
(define-fun left-fault () Bool (not right-runs))
(define-fun right-fault () Bool (and right-runs (not op-runs)))
(define-fun local-fault () Bool (and op-runs (not (= op #b00))))
(define-fun success () Bool (and op-runs (= op #b00)))
(define-fun first () (_ BitVec 2) (ite left-fault l (ite right-fault r op)))
(define-fun abi ((s (_ BitVec 2))) (_ BitVec 64)
  (ite (= s #b01) (_ bv65537 64) (ite (= s #b10) (_ bv65538 64) (_ bv0 64))))
(define-fun tag () (_ BitVec 64) (ite success (_ bv0 64) (_ bv1 64)))
(define-fun ok-field () (_ BitVec 64) (ite success value (_ bv0 64)))
(define-fun err-field () (_ BitVec 64) (abi first))
; Each counterexample is independently scoped; 8 UNSAT obligations.
(push) (assert (not (or left-fault right-fault local-fault success))) (check-sat) (pop)
(push) (assert (or (and left-fault right-fault) (and left-fault local-fault) (and left-fault success) (and right-fault local-fault) (and right-fault success) (and local-fault success))) (check-sat) (pop)
(push) (assert (and left-fault (or right-runs op-runs (not (= first l))))) (check-sat) (pop)
(push) (assert (and right-fault (or op-runs (not (= first r))))) (check-sat) (pop)
(push) (assert (and op-runs (not (= first op)))) (check-sat) (pop)
(push) (assert (and success (or (not (= tag (_ bv0 64))) (not (= ok-field value)) (not (= err-field (_ bv0 64)))))) (check-sat) (pop)
(push) (assert (and (not success) (or (not (= tag (_ bv1 64))) (not (= ok-field (_ bv0 64))) (not (or (= err-field (_ bv65537 64)) (= err-field (_ bv65538 64))))))) (check-sat) (pop)
; Ordered error composition is associative for already classified outcomes;
; evaluation order is still lexical, not a license to reassociate arithmetic.
(define-fun earlier ((a (_ BitVec 2)) (b (_ BitVec 2))) (_ BitVec 2) (ite (= a #b00) b a))
(push) (assert (not (= (earlier (earlier l r) op) (earlier l (earlier r op))))) (check-sat) (pop)
; 4 SAT reachability controls, including conflicting failures both ways.
(push) (assert (and (= l #b01) (= r #b10) (= err-field (_ bv65537 64)))) (check-sat) (pop)
(push) (assert (and (= l #b10) (= r #b01) (= err-field (_ bv65538 64)))) (check-sat) (pop)
(push) (assert (and (= l #b00) (= r #b00) (= op #b10) local-fault)) (check-sat) (pop)
(push) (assert (and success (= value (_ bv9223372036854775808 64)) (= ok-field value))) (check-sat) (pop)
; 4 SAT mutation witnesses: rightmost error, eager right evaluation,
; swapped error IDs, inactive Ok payload retained on Err.
(push) (assert (not (= first (earlier op (earlier r l))))) (check-sat) (pop)
(push) (assert (not (= right-runs true))) (check-sat) (pop)
(push) (assert (not (= err-field (ite (= first #b01) (_ bv65538 64) (ite (= first #b10) (_ bv65537 64) (_ bv0 64)))))) (check-sat) (pop)
(push) (assert (and (not success) (not (= ok-field value)))) (check-sat) (pop)

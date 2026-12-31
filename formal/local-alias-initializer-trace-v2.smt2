; Independent local scalar declaration trace model (not compiler refinement).
; spellings 0=const 1=@ 2=const mut 3=@mut 4=@ mut 5=val 6=val mut
; 7=implicit type-first const. Values are arbitrary i64 bit patterns.
; The initializer result and failure flag abstract the actual typed expression.
(set-logic QF_BV)
(declare-const q (_ BitVec 3))
(declare-const old (_ BitVec 64))
(declare-const incoming (_ BitVec 64))
(declare-const occupied Bool)
(declare-const type-ok Bool)
(declare-const eval-ok Bool)
; Source-level admission is distinct from initializer success.
(define-fun s-admit () Bool (and (not occupied) type-ok))
(define-fun s-evals () (_ BitVec 2) (ite s-admit #b01 #b00))
(define-fun s-publish () Bool (and s-admit eval-ok))
(define-fun s-value () (_ BitVec 64) (ite s-publish incoming old))
(define-fun s-trap () Bool (and s-admit (not eval-ok)))
(define-fun s-warn () Bool (= q #b110))
; Independently decode target qualifier: 0=fixed readonly, 1=fixed mutable.
(define-fun fixed-mut ((x (_ BitVec 3))) Bool
  (not (or (= x #b000) (= x #b001) (= x #b111))))
(define-fun target-kind () (_ BitVec 1) (ite (fixed-mut q) #b1 #b0))
; Target trace: stage 0 validation, stage 1 evaluate, stage 2 publish.
(define-fun t-stage () (_ BitVec 2)
 (ite occupied #b00 (ite (not type-ok) #b00 (ite eval-ok #b10 #b01))))
(define-fun t-evals () (_ BitVec 2) (ite (= t-stage #b00) #b00 #b01))
(define-fun t-value () (_ BitVec 64) (ite (= t-stage #b10) incoming old))
(define-fun t-publish () Bool (= t-stage #b10))
(define-fun t-trap () Bool (= t-stage #b01))
(define-fun t-warn () Bool (and (= target-kind #b1) (= q #b110)))
; Each counterexample must be UNSAT.
(push) (assert (not (= s-evals t-evals))) (check-sat) (pop)
(push) (assert (not (= s-publish t-publish))) (check-sat) (pop)
(push) (assert (not (= s-value t-value))) (check-sat) (pop)
(push) (assert (not (= s-trap t-trap))) (check-sat) (pop)
(push) (assert (not (= s-warn t-warn))) (check-sat) (pop)
; Fixed mutable aliases share canonical kind and cannot replace root.
(push) (assert (and (bvuge q #b010) (bvule q #b110) (not (= target-kind #b1)))) (check-sat) (pop)
(push) (assert (and (or occupied (not type-ok)) (or t-publish (not (= t-evals #b00))))) (check-sat) (pop)
(push) (assert (and (not eval-ok) (or t-publish (not (= t-value old))))) (check-sat) (pop)
(push) (assert (and t-publish (not (= t-evals #b01)))) (check-sat) (pop)
; Nonvacuity and mutant witnesses must be SAT.
; Success with different incoming, runtime trap, duplicate, and warning.
(push) (assert (and t-publish (not (= incoming old)))) (check-sat) (pop)
(push) (assert t-trap) (check-sat) (pop)
(push) (assert (and occupied type-ok eval-ok (not t-publish))) (check-sat) (pop)
(push) (assert (and t-warn t-publish)) (check-sat) (pop)
; Mutant double evaluation and premature publication disagree.
(push) (assert (and s-admit (not (= s-evals #b10)))) (check-sat) (pop)
(push) (assert (and s-trap (not (= incoming s-value)))) (check-sat) (pop)

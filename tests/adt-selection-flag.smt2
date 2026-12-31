; Abstract linear ADT candidate dispatch as in the recovered Rust checker.
; No claims about concrete payload representation, allocations or compiler soundness.
(set-logic QF_LIA)
(declare-const selected Bool)
(declare-const terminated Bool)
(declare-const tag-ok Bool)
(declare-const binder Bool)
(declare-const guard-present Bool)
(declare-const guard-true Bool)
(declare-const guard-traps Bool)
(declare-const body-exits Bool)
(declare-const count Int)
(assert (and (<= 0 count) (<= count 1) (= selected (= count 1))))
(define-fun reached () Bool (and (not selected) (not terminated)))
(define-fun candidate () Bool (and reached tag-ok))
(define-fun projection () Bool (and candidate binder))
(define-fun evaluate-guard () Bool (and candidate guard-present))
(define-fun trapped () Bool (and evaluate-guard guard-traps))
(define-fun choose () Bool (and candidate (or (not guard-present) (and guard-true (not guard-traps)))))
(define-fun selected-next () Bool (or selected choose))
(define-fun count-next () Int (+ count (ite choose 1 0)))
(define-fun terminated-next () Bool (or terminated trapped (and choose body-exits)))
; Inductive invariant: selected iff one body selected; at most one ever.
(push)(assert (not (and (<= 0 count-next) (<= count-next 1) (= selected-next (= count-next 1)))))(check-sat)(pop)
; Prior selection, including a body that returns normally to the enclosing block, suppresses work.
(push)(assert selected)(assert (or projection evaluate-guard choose))(check-sat)(pop)
; Terminal paths never project/evaluate/select.
(push)(assert terminated)(assert (or projection evaluate-guard choose))(check-sat)(pop)
; Only named binders in a reached matching candidate can project.
(push)(assert projection)(assert (or (not binder) (not tag-ok) (not reached)))(check-sat)(pop)
; Guard failure continues without committing a selection.
(push)(assert (and candidate guard-present (not guard-true) (not guard-traps)))
(assert (or selected-next terminated-next (not (= count-next 0))))(check-sat)(pop)
; Guard trap terminates without entering body.
(push)(assert trapped)(assert (or choose (not terminated-next)))(check-sat)(pop)
; Chosen non-returning statement must mark selected even when not terminal.
(push)(assert (and choose (not body-exits)))(assert (or (not selected-next) terminated-next))(check-sat)(pop)
; Three counterexamples to omitting selection flag, hoisting projection, or ignoring guard traps.
(push)(assert (and selected (not terminated) tag-ok binder (not guard-present)))(assert (not choose))(check-sat)(pop)
(push)(assert (and selected (not terminated) tag-ok binder))(assert (not projection))(check-sat)(pop)
(push)(assert (and candidate guard-present guard-true guard-traps))(assert (not choose))(check-sat)(pop)

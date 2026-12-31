; Atomic two-budget reference for one physical backing replacement.
; Tenant and process include the same old/new backing and different peer charges.
; Linearized transaction assumed. No claim that two independent locks implement it.
(set-logic QF_LIA)
(declare-const tc Int)
(declare-const pc Int)
(declare-const tp Int)
(declare-const pp Int)
(declare-const old Int)
(declare-const new Int)
(assert (and (>= tp 0) (>= pp tp) (>= old 0) (> new 0)
             (>= tc (+ tp old)) (>= pc (+ pp old))))
(define-fun tu () Int (+ tp old))
(define-fun pu () Int (+ pp old))
(define-fun ta () Bool (<= new (- tc tu)))
(define-fun pa () Bool (<= new (- pc pu)))
(define-fun admit () Bool (and ta pa))
(define-fun ts () Int (ite admit (+ tu new) tu))
(define-fun ps () Int (ite admit (+ pu new) pu))
(declare-const commit Bool)
(define-fun tf () Int (ite admit (- ts (ite commit old new)) ts))
(define-fun pf () Int (ite admit (- ps (ite commit old new)) ps))
; Both peak budgets remain valid for grow or shrink.
(push)(assert (or (> ts tc) (> ps pc)))(check-sat)(pop)
; Denial never partially charges a budget.
(push)(assert (not admit))(assert (or (distinct ts tu) (distinct ps pu)))(check-sat)(pop)
; Failed preparation refunds exactly staged replacement in both budgets.
(push)(assert (not commit))(assert (or (distinct tf tu) (distinct pf pu)))(check-sat)(pop)
; Successful physical old reclaim leaves exact new extent charged.
(push)(assert admit)(assert commit)
(assert (or (distinct tf (+ tp new)) (distinct pf (+ pp new))))(check-sat)(pop)
; Shared backing delta is equal in both budgets throughout.
(push)(assert (or (distinct (- ts tu) (- ps pu)) (distinct (- tf tu) (- pf pu))))(check-sat)(pop)
; No underflow or cap breach on either settlement.
(push)(assert (or (< tf 0) (< pf 0) (> tf tc) (> pf pc)))(check-sat)(pop)
; Independent one-sided admission has a reachable counterexample in either direction.
(push)(assert ta)(assert (not pa))(check-sat)(pop)
(push)(assert pa)(assert (not ta))(check-sat)(pop)
; Mutant partial charge on process denial changes tenant accounting.
(push)(assert ta)(assert (not pa))(assert (distinct (+ tu new) tu))(check-sat)(pop)
; Mutant delta-only peak check accepts a physical overcommit.
(push)(assert (> new old))(assert (> old 0))
(assert (<= (- new old) (- tc tu)))(assert (<= (- new old) (- pc pu)))
(assert (or (> (+ tu new) tc) (> (+ pu new) pc)))(check-sat)(pop)

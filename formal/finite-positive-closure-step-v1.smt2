; MODEL_ONLY: finite positive, already-grounded rules over eight fact IDs.
; Grounding/type checks and concrete scheduler fairness are outside this model.
(set-logic QF_BV)
(declare-const universe (_ BitVec 8))
(declare-const facts (_ BitVec 8))
(declare-const premises (_ BitVec 8))
(declare-const head (_ BitVec 8))
(declare-const closed (_ BitVec 8))
(define-fun subset ((a (_ BitVec 8)) (b (_ BitVec 8))) Bool (= (bvand a b) a))
(define-fun one ((v (_ BitVec 8))) Bool (and (distinct v #x00) (= (bvand v (bvsub v #x01)) #x00)))
(define-fun valid () Bool (and (one head) (subset head universe) (subset premises universe)))
(define-fun enabled () Bool (and valid (subset premises facts)))
(define-fun next () (_ BitVec 8) (ite enabled (bvor facts head) facts))
(define-fun card ((v (_ BitVec 8))) (_ BitVec 4)
  (bvadd ((_ zero_extend 3) ((_ extract 0 0) v)) ((_ zero_extend 3) ((_ extract 1 1) v))
         ((_ zero_extend 3) ((_ extract 2 2) v)) ((_ zero_extend 3) ((_ extract 3 3) v))
         ((_ zero_extend 3) ((_ extract 4 4) v)) ((_ zero_extend 3) ((_ extract 5 5) v))
         ((_ zero_extend 3) ((_ extract 6 6) v)) ((_ zero_extend 3) ((_ extract 7 7) v))))
(assert (subset facts universe))
; Invariant: closure never removes or invents out-of-universe facts.
(push)(assert (not (subset facts next)))(check-sat)(pop)
(push)(assert (not (subset next universe)))(check-sat)(pop)
; Leastness: any closed superset of the starting facts remains a superset.
; Applying this obligation inductively to every rule proves leastness of a saturated result.
(push)(assert (subset facts closed))(assert (=> (and valid (subset premises closed)) (subset head closed)))
(assert (not (subset next closed)))(check-sat)(pop)
; No unsupported transition, and a productive step consumes exactly one remaining fact.
(push)(assert (not enabled))(assert (distinct facts next))(check-sat)(pop)
(push)(assert (distinct facts next))(assert (distinct (card next) (bvadd (card facts) #x1)))(check-sat)(pop)
; Reapplying the same rule is idempotent; saturated state is unchanged.
(push)(assert (distinct next (ite (and valid (subset premises next)) (bvor next head) next)))(check-sat)(pop)
(push)(assert (subset head facts))(assert (distinct next facts))(check-sat)(pop)
; Productive insertion cannot exceed the finite universe rank.
(push)(assert (bvugt (card next) (card universe)))(check-sat)(pop)
; Mutants: firing without all premises, ignoring universe, deleting prior facts.
(push)(assert valid)(assert (not (subset premises facts)))(assert (distinct (bvor facts head) facts))(check-sat)(pop)
(push)(assert (one head))(assert (not (subset head universe)))(assert (subset premises facts))(check-sat)(pop)
(push)(assert enabled)(assert (not (subset facts head)))(check-sat)(pop)
; Nonvacuity: actual productive insertion, empty-premise rule, stable repeated rule.
(push)(assert enabled)(assert (distinct facts next))(check-sat)(pop)
(push)(assert (= premises #x00))(assert (= facts #x00))(assert enabled)(assert (distinct next facts))(check-sat)(pop)
(push)(assert enabled)(assert (subset head facts))(assert (= next facts))(check-sat)(pop)

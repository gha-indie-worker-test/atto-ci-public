; Closed finite matcher group versus expanded disjoint scalar arms.
; Reference induction only; production frontend/emitter refinement not assumed.
; Guard outcomes: 0=false,1=true,2=error. Terminal: 0=continue,1=select,2=error.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const prefix-hit Bool)
(declare-const new-hit Bool)
(declare-const reached Bool)
(declare-const guard-outcome Int)
(declare-const old-count Int)
(declare-const old-status Int)
(assert (and (<= 0 n) (< n 64) (<= 0 guard-outcome) (<= guard-outcome 2)))
(define-fun grouped-hit () Bool (and reached prefix-hit))
(define-fun group-status ((hit Bool)) Int (ite hit guard-outcome 0))
(define-fun group-count ((hit Bool)) Int (ite hit 1 0))
; Induction hypothesis: prior prefix refines grouped semantics.
(assert (= old-status (group-status grouped-hit)))
(assert (= old-count (group-count grouped-hit)))
; Distinct values guarantee that at most one equality holds, at every prefix.
(define-fun disjoint () Bool (not (and prefix-hit new-hit)))
(define-fun new-reached () Bool (and reached (= old-status 0) new-hit))
(define-fun expanded-status () Int (ite new-reached guard-outcome old-status))
(define-fun expanded-count () Int (+ old-count (ite new-reached 1 0)))
(define-fun next-hit () Bool (and reached (or prefix-hit new-hit)))
; Base (empty prefix) is the no-hit reference.
(push)(assert (not prefix-hit))(assert (or (distinct old-status 0) (distinct old-count 0)))(check-sat)(pop)
; Inductive refinement for terminal outcome and guard invocation count.
(push)(assert disjoint)(assert (distinct expanded-status (group-status next-hit)))(check-sat)(pop)
(push)(assert disjoint)(assert (distinct expanded-count (group-count next-hit)))(check-sat)(pop)
; At most one guard invocation for every admitted finite group.
(push)(assert disjoint)(assert (> expanded-count 1))(check-sat)(pop)
; No evaluation when the arm is not reached.
(push)(assert (not reached))(assert (or (distinct expanded-count 0) (distinct expanded-status 0)))(check-sat)(pop)
; Selected and error outcomes are absorbing.
(push)(assert (distinct old-status 0))(assert (or (distinct expanded-status old-status) (distinct expanded-count old-count)))(check-sat)(pop)
; False guard is not a selection, even if equality holds.
(push)(assert disjoint)(assert next-hit)(assert (= guard-outcome 0))(assert (distinct expanded-status 0))(check-sat)(pop)
; True guard selects, error propagates.
(push)(assert disjoint)(assert next-hit)(assert (= guard-outcome 1))(assert (distinct expanded-status 1))(check-sat)(pop)
(push)(assert disjoint)(assert next-hit)(assert (= guard-outcome 2))(assert (distinct expanded-status 2))(check-sat)(pop)
; Mutants: duplicate matching alternatives allow a second guard invocation.
(push)(assert reached)(assert prefix-hit)(assert new-hit)(assert (= guard-outcome 0))(assert (> expanded-count 1))(check-sat)(pop)
; A speculative guard can run even when no alternative matches.
(push)(assert reached)(assert (not prefix-hit))(assert (not new-hit))(assert (distinct 1 expanded-count))(check-sat)(pop)
; Dropping the prior selected outcome changes first-arm semantics.
(push)(assert reached)(assert prefix-hit)(assert (not new-hit))(assert (= guard-outcome 1))(assert (distinct 0 expanded-status))(check-sat)(pop)
; Swallowing the predicate/guard error would incorrectly continue.
(push)(assert reached)(assert new-hit)(assert (not prefix-hit))(assert (= guard-outcome 2))(assert (distinct 0 expanded-status))(check-sat)(pop)

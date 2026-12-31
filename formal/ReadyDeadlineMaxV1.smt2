; Abstract deadline composition for serialized Ready policy, no intervening commits.
; The primitive deadlines are assumed exact monotone thresholds. This proves
; composition, signed i64 horizon and disabled constraints, not ring/refill refinement.
(set-logic QF_LIA)
(define-fun MAX () Int 9223372036854775807)
(declare-const now Int)
(declare-const rate-on Bool)
(declare-const cool-on Bool)
(declare-const burst-on Bool)
(declare-const exhausted Bool)
(declare-const rate Int)
(declare-const cool Int)
(declare-const burst Int)
(declare-const tick Int)
(assert (and (<= 0 now) (<= now MAX) (<= 0 rate) (<= 0 cool) (<= 0 burst)))
(define-fun max2 ((a Int) (b Int)) Int (ite (> a b) a b))
(define-fun r () Int (ite rate-on rate now))
(define-fun c () Int (ite cool-on cool now))
(define-fun b () Int (ite burst-on burst now))
(define-fun deadline () Int (max2 now (max2 r (max2 c b))))
(define-fun available () Bool (and (not exhausted) (<= deadline MAX)))
(define-fun eligible ((t Int)) Bool
  (and (not exhausted) (<= now t) (<= t MAX)
       (or (not rate-on) (<= rate t))
       (or (not cool-on) (<= cool t))
       (or (not burst-on) (<= burst t))))
; 1: returned deadline is eligible
(push) (assert (and available (not (eligible deadline)))) (check-sat) (pop)
; 2: no earlier eligible tick
(push) (assert (and available (eligible tick) (< tick deadline))) (check-sat) (pop)
; 3: absent deadline implies no representable eligible tick
(push) (assert (and (not available) (eligible tick))) (check-sat) (pop)
; 4: after the deadline, eligibility persists without new commits
(push) (assert (and available (<= deadline tick) (<= tick MAX) (not (eligible tick)))) (check-sat) (pop)
; 5: disabled gates must not delay an otherwise eligible now
(push) (assert (and (eligible now) (not (= deadline now)))) (check-sat) (pop)
; 6: any accepted tick proves a representable deadline exists
(push) (assert (and (eligible tick) (not available))) (check-sat) (pop)
; defect controls: min/omitted constraint; clipping beyond signed horizon; exhausted ignored
(push) (assert (and (not exhausted) rate-on cool-on (not burst-on) (< now rate) (< rate cool) (<= cool MAX)
  (not (eligible (max2 now rate))))) (check-sat) (pop)
(push) (assert (and (not exhausted) burst-on (not rate-on) (not cool-on) (> burst MAX)
  (not (eligible MAX)))) (check-sat) (pop)
(push) (assert (and exhausted (not rate-on) (not cool-on) (not burst-on) (not (eligible now)))) (check-sat) (pop)

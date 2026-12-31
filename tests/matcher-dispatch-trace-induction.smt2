; Reference-only inductive transition proof for ordered matcher dispatch.
; Status: 0=running,1=selected,2=predicate error,3=guard error.
; Predicate and guard outcomes: 0=false,1=true,2=error.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const status Int)
(declare-const p Int)
(declare-const g Int)
(declare-const first Int)
(declare-const pred-count Int)
(declare-const guard-count Int)
(define-fun invariant ((k Int)(s Int)(f Int)(pc Int)(gc Int)) Bool
 (and (<= 0 k) (<= k 64) (<= 0 s) (<= s 3)
      (<= 0 gc) (<= gc pc) (<= pc k)
      (ite (= s 0) (and (= f (- 1)) (= pc k))
           (and (<= 0 f) (< f k) (= pc (+ f 1))))))
(assert (invariant n status first pred-count guard-count))
(assert (< n 64))
(assert (and (<= 0 p) (<= p 2) (<= 0 g) (<= g 2)))
(define-fun reached () Bool (= status 0))
(define-fun guard-reached () Bool (and reached (= p 1)))
(define-fun step-status () Int
 (ite (not reached) status
  (ite (= p 2) 2 (ite (= p 0) 0 (ite (= g 2) 3 (ite (= g 1) 1 0))))))
(define-fun step-first () Int
 (ite (and reached (distinct step-status 0)) n first))
(define-fun step-pred () Int (+ pred-count (ite reached 1 0)))
(define-fun step-guard () Int (+ guard-count (ite guard-reached 1 0)))
; Invariant is inductive and carries the index of the first terminal event.
(push)(assert (not (invariant (+ n 1) step-status step-first step-pred step-guard)))(check-sat)(pop)
; No predicate, guard or outcome changes after selection/error.
(push)(assert (not reached))(assert (or (distinct step-status status) (distinct step-first first) (distinct step-pred pred-count) (distinct step-guard guard-count)))(check-sat)(pop)
; Miss cannot invoke guard or terminate.
(push)(assert reached)(assert (= p 0))(assert (or (distinct step-status 0) (distinct step-guard guard-count)))(check-sat)(pop)
; Predicate error takes precedence over any guard outcome.
(push)(assert reached)(assert (= p 2))(assert (or (distinct step-status 2) (distinct step-guard guard-count)))(check-sat)(pop)
; True predicate invokes exactly one guard.
(push)(assert guard-reached)(assert (distinct step-guard (+ guard-count 1)))(check-sat)(pop)
(push)(assert guard-reached)(assert (= g 0))(assert (distinct step-status 0))(check-sat)(pop)
(push)(assert guard-reached)(assert (= g 1))(assert (distinct step-status 1))(check-sat)(pop)
(push)(assert guard-reached)(assert (= g 2))(assert (distinct step-status 3))(check-sat)(pop)
; Terminal event index and counts never exceed the bounded prefix.
(push)(assert (and reached (distinct step-status 0)))(assert (or (distinct step-first n) (distinct step-pred (+ n 1))))(check-sat)(pop)
(push)(assert (or (> step-pred 64) (> step-guard step-pred)))(check-sat)(pop)
; Mutants: eager predicate, guard after miss/error, ignored predicate error,
; overwritten first terminal index, guard evaluation twice.
(push)(assert (not reached))(assert (distinct (+ pred-count 1) step-pred))(check-sat)(pop)
(push)(assert reached)(assert (= p 0))(assert (distinct (+ guard-count 1) step-guard))(check-sat)(pop)
(push)(assert reached)(assert (= p 2))(assert (= g 1))(assert (distinct 1 step-status))(check-sat)(pop)
(push)(assert (not reached))(assert (distinct n step-first))(check-sat)(pop)
(push)(assert guard-reached)(assert (distinct (+ guard-count 2) step-guard))(check-sat)(pop)

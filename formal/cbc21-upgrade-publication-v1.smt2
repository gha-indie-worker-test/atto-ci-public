; CBC21 per-actor upgrade publication: abstract model, not a compiler or runtime.
; Companion to proposals/cbc-verified-hot-upgrade-v1.md and spec/27 section 3.
; One actor incarnation upgrading code generation N -> N+1 (copy-then-switch).
;
; phase: 0 running, 1 draining (ingress frozen), 2 migrating (new heap staged),
;        3 published (N+1 authoritative, old heap awaiting retirement),
;        4 settled (old heap retired).
; gen: 0 = generation N code is installed, 1 = generation N+1 code is installed.
; oa/na: authoritative-state token held by the old / new heap (linear: oa + na = 1).
; oh/nh: old / new heap allocated (0/1).
; lz: live generation-N invocations (running or suspended continuations).
; ing: ingress admits new invocations (0/1).
; so/sn: old / new heap sizes; b: per-actor heap budget (CBC05).
;
; Assumptions: atomic abstract actions, one upgrade at a time, sizes and budget are
; mathematical integers, authentic generation metadata. Machine arithmetic,
; scheduler fairness, queued-mail conversion (spec/27 3.4, formal/upgrade-mailbox-seam-v1.md),
; canary traffic routing (formal/actor-canary-sticky-drain-v1.md) and backend
; refinement are NOT modelled.
(set-logic ALL)
(declare-datatype S ((st (phase Int) (gen Int) (oa Int) (na Int) (oh Int) (nh Int)
                         (lz Int) (ing Int) (so Int) (sn Int) (b Int))))

(define-fun bit ((x Int)) Bool (or (= x 0) (= x 1)))
(define-fun used ((s S)) Int (+ (* (oh s) (so s)) (* (nh s) (sn s))))

(define-fun inv ((s S)) Bool
  (and (<= 0 (phase s)) (<= (phase s) 4)
       (bit (gen s)) (bit (oa s)) (bit (na s)) (bit (oh s)) (bit (nh s)) (bit (ing s))
       (<= 0 (lz s)) (<= 0 (so s)) (<= 0 (sn s))
       ; I1 linear authority: exactly one authoritative state, never zero, never two.
       (= (+ (oa s) (na s)) 1)
       ; I2 authority is backed by a live heap.
       (=> (= (oa s) 1) (= (oh s) 1))
       (=> (= (na s) 1) (= (nh s) 1))
       ; I3 budget: the copy-then-switch window never exceeds the budget.
       (<= (used s) (b s))
       ; I4 before publication the old state is authoritative and generation N is installed.
       (=> (<= (phase s) 2) (and (= (oa s) 1) (= (gen s) 0) (= (oh s) 1)))
       ; I5 after publication the new state is authoritative and generation N+1 is installed.
       (=> (>= (phase s) 3) (and (= (na s) 1) (= (gen s) 1)))
       ; I6 no mixed generations: generation-N invocations live only before migration.
       (=> (> (lz s) 0) (<= (phase s) 1))
       ; I7 ingress is frozen across the drain/migrate seam.
       (= (ing s) (ite (or (= (phase s) 1) (= (phase s) 2)) 0 1))
       ; I8 the new heap exists only while staged or installed.
       (=> (<= (phase s) 1) (= (nh s) 0))
       ; I9 a staged migration always has its new heap (the first induction attempt
       ;    lacked this and produced a SAT counterexample at publish: phase 2, nh = 0).
       (=> (= (phase s) 2) (= (nh s) 1))
       (=> (= (phase s) 4) (= (oh s) 0))))

(define-fun initial ((so0 Int) (b0 Int)) S (st 0 0 1 0 1 0 0 1 so0 0 b0))

; op: 0 start invocation, 1 finish invocation, 2 freeze, 3 begin-migrate,
;     4 abort-before-publish (decline / overrun / drain deadline / NO_MEMORY),
;     5 publish, 6 retire old heap, 7 next upgrade (N+1 becomes the new N).
(define-fun step ((s S) (t S) (op Int) (n Int)) Bool
  (or
    (and (= op 0) (= (phase s) 0)
         (= t (st 0 0 1 0 1 0 (+ (lz s) 1) 1 (so s) (sn s) (b s))))
    (and (= op 1) (<= (phase s) 1) (> (lz s) 0)
         (= t (st (phase s) (gen s) (oa s) (na s) (oh s) (nh s) (- (lz s) 1) (ing s) (so s) (sn s) (b s))))
    (and (= op 2) (= (phase s) 0)
         (= t (st 1 0 1 0 1 0 (lz s) 0 (so s) (sn s) (b s))))
    ; BUSY (lz > 0) and NO_MEMORY (budget) are refusals that leave s unchanged.
    (and (= op 3) (= (phase s) 1) (= (lz s) 0) (<= 0 n) (<= (+ (so s) n) (b s))
         (= t (st 2 0 1 0 1 1 0 0 (so s) n (b s))))
    ; Abort returns authority linearly: old heap untouched, staged heap scrubbed.
    ; Generation-N invocations still draining (phase 1) keep running on generation N.
    (and (= op 4) (or (= (phase s) 1) (= (phase s) 2))
         (= t (st 0 0 1 0 1 0 (lz s) 1 (so s) 0 (b s))))
    ; Publication: code + heap + epoch under one atomic switch; authority moves once.
    (and (= op 5) (= (phase s) 2)
         (= t (st 3 1 0 1 1 1 0 1 (so s) (sn s) (b s))))
    (and (= op 6) (= (phase s) 3)
         (= t (st 4 1 0 1 0 1 0 1 (so s) (sn s) (b s))))
    ; A downgrade after publication is a fresh upgrade from this point (#662 section 5).
    (and (= op 7) (= (phase s) 4)
         (= t (st 0 0 1 0 1 0 0 1 (sn s) 0 (b s))))))

; Deliberately defective transitions (each must yield a SAT counterexample).
; d=0 publish that leaves the old token live (duplicated authority)
; d=1 begin-migrate without the budget check
; d=2 begin-migrate while generation-N invocations are live (no drain)
; d=3 post-publication "rollback" that restores old authority without a reverse migrator
; d=4 abort that also discards the old heap (lost state)
(define-fun bad ((s S) (t S) (d Int) (n Int)) Bool
  (or
    (and (= d 0) (= (phase s) 2)
         (= t (st 3 1 1 1 1 1 0 1 (so s) (sn s) (b s))))
    (and (= d 1) (= (phase s) 1) (= (lz s) 0) (<= 0 n)
         (= t (st 2 0 1 0 1 1 0 0 (so s) n (b s))))
    (and (= d 2) (= (phase s) 1) (<= 0 n) (<= (+ (so s) n) (b s))
         (= t (st 2 0 1 0 1 1 (lz s) 0 (so s) n (b s))))
    (and (= d 3) (= (phase s) 4)
         (= t (st 0 0 1 0 (oh s) 0 0 1 (so s) 0 (b s))))
    (and (= d 4) (= (phase s) 2)
         (= t (st 0 0 1 0 0 0 0 1 (so s) 0 (b s))))))

(declare-const s S)
(declare-const t S)
(declare-const n Int)
(declare-const so0 Int)
(declare-const b0 Int)

; ---- Safety: initial state satisfies the invariant (expect unsat) ----
(echo "init")
(push) (assert (<= 0 so0)) (assert (<= so0 b0)) (assert (not (inv (initial so0 b0)))) (check-sat) (pop)

; ---- Safety: every legal transition preserves the invariant (expect unsat x8) ----
(echo "preserve op0 start-invocation")
(push) (assert (inv s)) (assert (step s t 0 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op1 finish-invocation")
(push) (assert (inv s)) (assert (step s t 1 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op2 freeze")
(push) (assert (inv s)) (assert (step s t 2 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op3 begin-migrate")
(push) (assert (inv s)) (assert (step s t 3 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op4 abort-before-publish")
(push) (assert (inv s)) (assert (step s t 4 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op5 publish")
(push) (assert (inv s)) (assert (step s t 5 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op6 retire-old")
(push) (assert (inv s)) (assert (step s t 6 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "preserve op7 next-upgrade")
(push) (assert (inv s)) (assert (step s t 7 n)) (assert (not (inv t))) (check-sat) (pop)

; ---- Safety: abort returns exactly the old state (expect unsat) ----
(echo "abort-returns-old-heap-untouched")
(push) (assert (inv s)) (assert (step s t 4 n))
       (assert (not (and (= (oa t) 1) (= (oh t) 1) (= (so t) (so s)) (= (nh t) 0) (= (gen t) 0))))
       (check-sat) (pop)

; ---- Safety: no transition goes from published back to generation N
;      except through a fresh upgrade from settled (expect unsat) ----
(echo "no-direct-post-publication-rollback")
(push) (assert (inv s)) (assert (>= (phase s) 3)) (assert (<= (phase s) 3))
       (assert (or (step s t 0 n) (step s t 1 n) (step s t 2 n) (step s t 3 n)
                   (step s t 4 n) (step s t 5 n) (step s t 6 n) (step s t 7 n)))
       (assert (= (gen t) 0)) (check-sat) (pop)

; ---- Feasibility controls: each legal operation is enabled somewhere (expect sat x8) ----
(echo "feasible op0") (push) (assert (inv s)) (assert (step s t 0 n)) (check-sat) (pop)
(echo "feasible op1") (push) (assert (inv s)) (assert (step s t 1 n)) (check-sat) (pop)
(echo "feasible op2") (push) (assert (inv s)) (assert (step s t 2 n)) (check-sat) (pop)
(echo "feasible op3") (push) (assert (inv s)) (assert (step s t 3 n)) (check-sat) (pop)
(echo "feasible op4") (push) (assert (inv s)) (assert (step s t 4 n)) (check-sat) (pop)
(echo "feasible op5") (push) (assert (inv s)) (assert (step s t 5 n)) (check-sat) (pop)
(echo "feasible op6") (push) (assert (inv s)) (assert (step s t 6 n)) (check-sat) (pop)
(echo "feasible op7") (push) (assert (inv s)) (assert (step s t 7 n)) (check-sat) (pop)

; ---- Refusal controls (expect unsat): begin-migrate is disabled when BUSY or over budget ----
(echo "busy-refused")
(push) (assert (inv s)) (assert (> (lz s) 0)) (assert (step s t 3 n)) (check-sat) (pop)
(echo "no-memory-refused")
(push) (assert (inv s)) (assert (> (+ (so s) n) (b s))) (assert (step s t 3 n)) (check-sat) (pop)

; ---- Defect witnesses: each defective transition breaks the invariant (expect sat x5) ----
(echo "defect d0 duplicated-authority")
(push) (assert (inv s)) (assert (bad s t 0 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "defect d1 unchecked-budget")
(push) (assert (inv s)) (assert (bad s t 1 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "defect d2 migrate-without-drain")
(push) (assert (inv s)) (assert (bad s t 2 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "defect d3 rollback-without-reverse-migrator")
(push) (assert (inv s)) (assert (bad s t 3 n)) (assert (not (inv t))) (check-sat) (pop)
(echo "defect d4 abort-loses-old-state")
(push) (assert (inv s)) (assert (bad s t 4 n)) (assert (not (inv t))) (check-sat) (pop)

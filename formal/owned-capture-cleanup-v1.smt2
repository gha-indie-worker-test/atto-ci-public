; Abstract single-owner activation with monotone cleanup and transfer.
; Phase: 0 empty, 1 live, 2 disposed, 3 transferred.
; Actions: 0 no-op, 1 init, 2 use, 3 normal return, 4 trap,
; 5 cancel, 6 move, 7 suspend (only empty/terminal).
; Counters are mathematical integers; invariant bounds them to {0,1}.
(set-logic QF_LIA)
(declare-const p Int)
(declare-const a Int)
(declare-const alloc Int)
(declare-const drop Int)
(declare-const moved Int)
(define-fun inv ((s Int) (i Int) (d Int) (m Int)) Bool
 (and (<= 0 s) (<= s 3) (<= 0 i) (<= i 1)
      (<= 0 d) (<= d 1) (<= 0 m) (<= m 1)
      (= i (+ d m (ite (= s 1) 1 0)))
      (= (= s 0) (= i 0))
      (= (= s 2) (= d 1))
      (= (= s 3) (= m 1))))
(define-fun cleanup () Bool (and (<= 3 a) (<= a 5)))
(define-fun admitted () Bool
 (or (= a 0) (and (= a 1) (= p 0))
     (and (= a 2) (= p 1)) cleanup
     (and (= a 6) (= p 1)) (and (= a 7) (not (= p 1)))))
(define-fun next () Int
 (ite (= a 1) 1 (ite (and cleanup (= p 1)) 2 (ite (= a 6) 3 p))))
(define-fun ni () Int (+ alloc (ite (= a 1) 1 0)))
(define-fun nd () Int (+ drop (ite (and cleanup (= p 1)) 1 0)))
(define-fun nm () Int (+ moved (ite (= a 6) 1 0)))
(assert (inv p alloc drop moved))
; Initial state establishes invariant.
(push)
(assert (not (inv 0 0 0 0)))
(check-sat)
(pop)
; Arbitrary admitted transition preserves conservation and exact ownership.
(push)
(assert admitted)
(assert (not (inv next ni nd nm)))
(check-sat)
(pop)
; Cleanup eliminates live ownership, including trap and cancellation.
(push)
(assert (and admitted cleanup))
(assert (= next 1))
(check-sat)
(pop)
; Cleanup is idempotent after terminal states.
(push)
(assert (and admitted cleanup (or (= p 2) (= p 3))))
(assert (or (not (= nd drop)) (not (= nm moved)) (not (= next p))))
(check-sat)
(pop)
; Move consumes ownership without destroying it.
(push)
(assert (and admitted (= a 6)))
(assert (or (not (= next 3)) (not (= nd drop)) (not (= nm (+ moved 1)))))
(check-sat)
(pop)
; No use after destruction or move, no suspend while owning stack capture.
(push)
(assert admitted)
(assert (or (and (= a 2) (not (= p 1))) (and (= a 7) (= p 1))))
(check-sat)
(pop)
; Mutation: skip drop on cancellation.
(push)
(assert (and (= p 1) (= a 5)))
(assert (not (inv next ni drop nm)))
(check-sat)
(pop)
; Mutation: drop after move.
(push)
(assert (and (= p 3) (= a 4)))
(assert (not (inv next ni (+ drop 1) nm)))
(check-sat)
(pop)
; Mutation: initialize same capture twice.
(push)
(assert (and (= p 1) (= a 1)))
(assert (not (inv 1 ni nd nm)))
(check-sat)
(pop)
; Mutation: transfer while retaining local ownership.
(push)
(assert (and (= p 1) (= a 6)))
(assert (not (inv p ni nd nm)))
(check-sat)
(pop)

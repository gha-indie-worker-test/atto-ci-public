; Inductive integer abstraction of a single explicit 5-to-3 shrink.
; j/f are the enter/exit log indices, zero means absent. The exit may be
; appended only after the enter is committed. No Raft algorithm or disk proof.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const c Int)
(declare-const j Int)
(declare-const f Int)
(declare-const k Int)
(define-fun valid ((n Int) (c Int) (j Int) (f Int)) Bool
 (and (<= 0 c n) (<= 0 j n) (<= 0 f n)
      (or (= f 0) (and (> j 0) (< j f) (<= j c)))))
(define-fun phase ((c Int) (j Int) (f Int)) Int
 (ite (and (> f 0) (<= f c)) 2 (ite (and (> j 0) (<= j c)) 1 0)))
(define-fun replay ((c Int) (j Int) (f Int)) Int
 (ite (or (= j 0) (> j c)) 0 (ite (or (= f 0) (> f c)) 1 2)))
(assert (valid n c j f))
; 1 normal append preserves the inductive invariant and phase
(push)
(assert (not (and (valid (+ n 1) c j f) (= (phase c j f) (phase c j f)))))
(check-sat)
(pop)
; 2 append enter: membership is not effective until committed
(push)
(assert (= j 0))
(assert (or (not (valid (+ n 1) c (+ n 1) f)) (not (= (phase c j f) (phase c (+ n 1) f)))))
(check-sat)
(pop)
; 3 append exit only after committed enter
(push)
(assert (and (= f 0) (= (phase c j f) 1)))
(assert (or (not (valid (+ n 1) c j (+ n 1))) (not (= (phase c j f) (phase c j (+ n 1))))))
(check-sat)
(pop)
; 4 advance commit one entry: cannot regress or skip the joint phase
(push)
(assert (< c n))
(assert (or (not (valid n (+ c 1) j f)) (< (phase (+ c 1) j f) (phase c j f)) (> (- (phase (+ c 1) j f) (phase c j f)) 1)))
(check-sat)
(pop)
; 5 trim only the uncommitted suffix: committed phase and invariant preserved
(push)
(assert (<= c k n))
(assert (or (not (valid k c (ite (> j k) 0 j) (ite (> f k) 0 f)))
 (not (= (phase c j f) (phase c (ite (> j k) 0 j) (ite (> f k) 0 f))))))
(check-sat)
(pop)
; 6 independent prefix replay yields same phase for every valid index tuple
(push)
(assert (not (= (phase c j f) (replay c j f))))
(check-sat)
(pop)
; 7 uncommitted exit cannot make final membership active
(push)
(assert (and (> f c) (> f 0)))
(assert (not (= (replay c j f) 1)))
(check-sat)
(pop)
; 8 uncommitted enter cannot make joint membership active
(push)
(assert (and (> j c) (> j 0)))
(assert (not (= (replay c j f) 0)))
(check-sat)
(pop)
; Controls: tail rather than committed prefix, at each transition
(push)
(assert (and (> j c) (not (= (phase n j f) (phase c j f)))))
(check-sat)
(pop)
(push)
(assert (and (> f c) (not (= (phase n j f) (phase c j f)))))
(check-sat)
(pop)
; Fixed old config on restart is incorrect after enter or exit
(push)
(assert (= (phase c j f) 1))
(check-sat)
(pop)
(push)
(assert (= (phase c j f) 2))
(check-sat)
(pop)
; Trimming a committed enter can lose authority despite well-formed shorter log
(push)
(assert (and (= (phase c j f) 1) (<= 0 k) (< k j)))
(assert (and (valid k k 0 0) (not (= (phase c j f) (phase k 0 0)))))
(check-sat)
(pop)

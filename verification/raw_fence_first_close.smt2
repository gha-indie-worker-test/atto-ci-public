; Bounded symbolic raw-fence scanner, six body characters, widths 1..3.
; 0 = other, 1 = opening quote character, 2 = pipe, 3 = end sentinel.
; The reference tests the exact delimiter directly at every possible index.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const d Int)
(declare-const e Int)
(declare-const f Int)
(declare-const n Int)
(assert (and (<= 1 n) (<= n 3)))
(assert (and (<= 0 a) (<= a 2) (<= 0 b) (<= b 2) (<= 0 c) (<= c 2)
             (<= 0 d) (<= d 2) (<= 0 e) (<= e 2) (<= 0 f) (<= f 2)))
(define-fun ch ((i Int)) Int (ite (= i 0) a (ite (= i 1) b (ite (= i 2) c (ite (= i 3) d (ite (= i 4) e (ite (= i 5) f 3)))))))
(define-fun pipe ((i Int)) Bool (= (ch i) 2))
(define-fun advance ((i Int)) Int (ite (pipe i) (+ i 1) i))
(define-fun run-end ((i Int)) Int (advance (advance (advance (advance (advance (advance i)))))))
(define-fun close ((i Int)) Bool (and (= (ch i) 1) (= (- (run-end (+ i 1)) i 1) n)))
(define-fun step ((i Int)) Int
  (ite (>= i 6) 6 (ite (= (ch i) 1) (ite (close i) i (run-end (+ i 1))) (+ i 1))))
(define-fun got () Int (step (step (step (step (step (step 0)))))))
(define-fun oracle-at ((i Int)) Bool
  (and (= (ch i) 1) (pipe (+ i 1))
       (ite (= n 1) (not (pipe (+ i 2)))
            (and (pipe (+ i 2)) (ite (= n 2) (not (pipe (+ i 3)))
                 (and (pipe (+ i 3)) (not (pipe (+ i 4)))))))))
(define-fun want () Int
  (ite (oracle-at 0) 0 (ite (oracle-at 1) 1 (ite (oracle-at 2) 2
       (ite (oracle-at 3) 3 (ite (oracle-at 4) 4 (ite (oracle-at 5) 5 6)))))))
; Scanner and independent direct oracle agree for every symbolic body.
(push)
(assert (not (= got want)))
(check-sat)
(pop)
; A stopped scanner never accepts a non-delimiter.
(push)
(assert (< got 6))
(assert (not (oracle-at got)))
(check-sat)
(pop)
; A wrong rule treating extra pipes as a valid close yields a counterexample.
(push)
(assert (= a 1))
(assert (>= (- (run-end 1) 1) n))
(assert (not (oracle-at 0)))
(check-sat)
(pop)
; Skipping the character after a failed delimiter may miss a later quote.
(push)
(assert (= a 1))
(assert (not (close 0)))
(assert (= want (run-end 1)))
(assert (< want 6))
(check-sat)
(pop)

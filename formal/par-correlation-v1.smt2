; Abstract single-slot unary receipt correlation. NOT runtime or cryptographic evidence.
(set-logic ALL)
; ready=0, pending=1, committed=2, retired=3. Epoch and nonce are unbounded.
(declare-datatype S ((st (phase Int) (epoch Int) (nonce Int) (settled Int))))
(define-fun inv ((s S)) Bool
 (and (<= 0 (phase s)) (<= (phase s) 3) (>= (epoch s) 1)
      (>= (nonce s) 0) (>= (settled s) 0)
      (ite (or (= (phase s) 1) (= (phase s) 2))
          (= (nonce s) (+ (settled s) 1))
          (= (nonce s) (settled s)))))
(define-fun init () S (st 0 1 0 0))
(define-fun matches ((s S) (e Int) (n Int)) Bool
 (and (= e (epoch s)) (= n (nonce s))))
; prepare=0, commit=1, reply=2, retire=3, restart=4, rejected delivery=5.
(define-fun step ((s S) (t S) (op Int) (e Int) (n Int)) Bool
 (or
  (and (= op 0) (= (phase s) 0) (= t (st 1 (epoch s) (+ (nonce s) 1) (settled s))))
  (and (= op 1) (= (phase s) 1) (matches s e n) (= t (st 2 (epoch s) (nonce s) (settled s))))
  (and (= op 2) (= (phase s) 2) (matches s e n) (= t (st 0 (epoch s) (nonce s) (nonce s))))
  (and (= op 3) (<= 0 (phase s)) (<= (phase s) 2) (= t (st 3 (epoch s) (nonce s) (nonce s))))
  (and (= op 4) (= (phase s) 3) (= t (st 0 (+ (epoch s) 1) 0 0)))
  (and (= op 5) (not (and (= (phase s) 2) (matches s e n))) (= t s))))
(declare-const s S)
(declare-const t S)
(declare-const op Int)
(declare-const e Int)
(declare-const n Int)
; 8 safety obligations, each asks for a counterexample.
(push)(assert (not (inv init)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t op e n) (not (inv t))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 2 e n) (or (distinct e (epoch s)) (distinct n (nonce s)))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 2 e n) (distinct (phase s) 2)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 2 e n) (<= n (settled s))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 5 e n) (distinct s t)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 4 e n) (<= (epoch t) (epoch s))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t op e n) (= (phase s) 3) (= (phase t) 0) (distinct op 4)))(check-sat)(pop)
; 4 satisfiable controls: legal reply, stale generation denial, duplicate denial, weakened match.
(push)(assert (and (inv s) (step s t 2 e n)))(check-sat)(pop)
(push)(assert (and (inv s) (= (phase s) 2) (= n (nonce s)) (< e (epoch s)) (step s t 5 e n)))(check-sat)(pop)
(push)(assert (and (inv s) (= (phase s) 2) (= e (epoch s)) (= n (settled s)) (step s t 5 e n)))(check-sat)(pop)
(push)(assert (and (inv s) (= (phase s) 2) (= n (nonce s)) (distinct e (epoch s)) (= t (st 0 (epoch s) (nonce s) (nonce s))) (not (step s t 2 e n))))(check-sat)(pop)

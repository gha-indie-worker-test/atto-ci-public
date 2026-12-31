; Abstract two-unit deployment admission. Exact integer costs, authenticated inputs assumed.
; Not a compiler/runtime refinement proof. A positive result cannot grant deployment authority.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const live Int)
(declare-const a Int)
(declare-const b Int)
(declare-const epoch Int)
(declare-const expected Int)
(declare-const authorized Bool)
(declare-const compatible Bool)
(define-fun max64 () Int 18446744073709551615)
(assert (and (<= 0 live cap) (<= cap max64) (<= 0 a max64) (<= 0 b max64)
             (<= 0 epoch max64) (<= 0 expected max64)))
(define-fun room () Bool (and (<= a (- cap live)) (<= b (- (- cap live) a))))
(define-fun admit () Bool (and authorized compatible (= expected epoch) (< epoch max64) room))
(define-fun next_live () Int (ite admit (+ live a b) live))
(define-fun next_epoch () Int (ite admit (+ epoch 1) epoch))
; 1 admitted state cannot exceed cap / unsigned 64-bit range.
(push) (assert (or (< next_live 0) (> next_live cap))) (check-sat) (pop)
; 2 denial is atomic and leaves resource usage and generation unchanged.
(push) (assert (and (not admit) (or (not (= next_live live)) (not (= next_epoch epoch))))) (check-sat) (pop)
; 3 stale, unauthorized or incompatible request cannot commit.
(push) (assert (and admit (or (not authorized) (not compatible) (not (= expected epoch))))) (check-sat) (pop)
; 4 admitted epoch is fresh and representable.
(push) (assert (and admit (or (<= next_epoch epoch) (> next_epoch max64)))) (check-sat) (pop)
; 5 remaining-budget guard exactly matches mathematical sum check.
(push) (assert (xor room (<= (+ live a b) cap))) (check-sat) (pop)
; 6 nonvacuous admitted instance.
(push) (assert admit) (assert (= a 1)) (assert (= b 1)) (check-sat) (pop)
; 7 mutant: independently checking each unit against remaining room is insufficient.
(push) (assert (and (<= a (- cap live)) (<= b (- cap live)) (> (+ live a b) cap))) (check-sat) (pop)
; 8 mutant: omit epoch match.
(push) (assert (and authorized compatible room (< epoch max64) (not (= expected epoch)))) (check-sat) (pop)
; 9 mutant: omit authorization.
(push) (assert (and (not authorized) compatible room (= expected epoch) (< epoch max64))) (check-sat) (pop)
; 10 mutant: omit epoch exhaustion guard.
(push) (assert (and authorized compatible room (= expected epoch) (= epoch max64) (> (+ epoch 1) max64))) (check-sat) (pop)
; Transport capability refinement, independently abstracted (directional capability bits).
(declare-const require_durable Bool)
(declare-const has_durable Bool)
(declare-const require_order Bool)
(declare-const has_order Bool)
(declare-const require_auth Bool)
(declare-const has_auth Bool)
(declare-const require_retry Bool)
(declare-const has_retry Bool)
(define-fun refines () Bool (and (=> require_durable has_durable) (=> require_order has_order)
                                (=> require_auth has_auth) (=> require_retry has_retry)))
; 11 no missing required capability when refinement passes.
(push) (assert (and refines (or (and require_durable (not has_durable)) (and require_order (not has_order)) (and require_auth (not has_auth)) (and require_retry (not has_retry))))) (check-sat) (pop)
; 12 nonvacuous refinement.
(push) (assert (and refines require_durable require_order require_auth require_retry)) (check-sat) (pop)
; 13-16 individually omitted capability checks admit concrete weakening.
(push) (assert (and (=> require_order has_order) (=> require_auth has_auth) (=> require_retry has_retry) require_durable (not has_durable))) (check-sat) (pop)
(push) (assert (and (=> require_durable has_durable) (=> require_auth has_auth) (=> require_retry has_retry) require_order (not has_order))) (check-sat) (pop)
(push) (assert (and (=> require_durable has_durable) (=> require_order has_order) (=> require_retry has_retry) require_auth (not has_auth))) (check-sat) (pop)
(push) (assert (and (=> require_durable has_durable) (=> require_order has_order) (=> require_auth has_auth) require_retry (not has_retry))) (check-sat) (pop)

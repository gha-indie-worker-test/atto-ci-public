; Compositional reference, arbitrary finite number of slots, per-slot generations,
; dynamic positive owner ID, independent shared capacity, serialized atomic steps.
; Trusted caller/token identity and physically completed retire events assumed.
; Not a production runtime, authentication, scheduling, or weak-memory proof.
(set-logic QF_AUFLIA)
(declare-const n Int)
(declare-const limit Int)
(declare-const cap Int)
(declare-const p (Array Int Int)) ; 0 idle, 1 live, 2 receipt pending, 3 exhausted
(declare-const g (Array Int Int))
(declare-const o (Array Int Int))
(declare-const counts (Array Int Int)) ; occupied prefix on [0,k)
(declare-const closed Bool)
(declare-const idx Int)
(declare-const j Int)
(declare-const k Int)
(declare-const caller Int)
(declare-const token-slot Int)
(declare-const token-gen Int)
(declare-const token-owner Int)
(declare-const op Int) ; 0 allocate, 1 retire, 2 settle, 3 close
(define-fun valid ((i Int)) Bool (and (<= 0 i) (< i n)))
(define-fun occupied ((s Int)) Int (ite (or (= s 1) (= s 2)) 1 0))
(define-fun local ((s Int) (v Int) (owner Int)) Bool
 (and (<= 0 s 3) (<= 0 v limit) (>= owner 0)
  (=> (= s 0) (< v limit)) (=> (= s 3) (= v limit))
  (=> (= (occupied s) 1) (and (> v 0) (> owner 0)))
  (=> (= (occupied s) 0) (= owner 0))))
(define-fun auth () Bool (and (= token-slot idx) (= token-gen (select g idx))
 (= token-owner (select o idx)) (= caller (select o idx))))
(define-fun busy () Int (select counts n))
(define-fun alloc () Bool (and (= op 0) (valid idx) (= (select p idx) 0)
 (not closed) (< busy cap) (< (select g idx) limit) (> caller 0)))
(define-fun retire () Bool (and (= op 1) (valid idx) (= (select p idx) 1) auth))
(define-fun settle () Bool (and (= op 2) (valid idx) (= (select p idx) 2) auth))
(define-fun shut () Bool (and (= op 3) (not closed)))
(define-fun accepted () Bool (or alloc retire settle shut))
(define-fun p2 () (Array Int Int) (ite alloc (store p idx 1)
 (ite retire (store p idx 2) (ite settle (store p idx (ite (= (select g idx) limit) 3 0)) p))))
(define-fun g2 () (Array Int Int) (ite alloc (store g idx (+ (select g idx) 1)) g))
(define-fun o2 () (Array Int Int) (ite alloc (store o idx caller) (ite settle (store o idx 0) o)))
(define-fun closed2 () Bool (or closed shut))
(define-fun delta () Int (- (occupied (select p2 idx)) (occupied (select p idx))))
(define-fun prefix2 ((i Int)) Int (+ (select counts i) (ite (and (valid idx) (> i idx)) delta 0)))
(define-fun recurrence ((i Int)) Bool (=> (valid i)
 (= (select counts (+ i 1)) (+ (select counts i) (occupied (select p i))))))
(assert (and (>= n 0) (> limit 0) (<= limit 18446744073709551615) (<= 0 cap n)))
(assert (=> (valid idx) (local (select p idx) (select g idx) (select o idx))))
(assert (=> (valid j) (local (select p j) (select g j) (select o j))))
(assert (and (= (select counts 0) 0) (<= 0 busy cap)))
; Consequence of a consistent occupied prefix: an occupied selected slot is counted.
(assert (=> (valid idx) (>= busy (occupied (select p idx)))))
(assert (recurrence k))
; 1 local induction at arbitrary valid slot, 2 pointwise prefix recurrence.
(push)(assert (valid j))(assert (not (local (select p2 j) (select g2 j) (select o2 j))))(check-sat)(pop)
(push)(assert (valid k))(assert (distinct (prefix2 (+ k 1)) (+ (prefix2 k) (occupied (select p2 k)))))(check-sat)(pop)
; 3 zero prefix, 4 capacity bound, 5 exact accounting.
(push)(assert (distinct (prefix2 0) 0))(check-sat)(pop)
(push)(assert (not (<= 0 (prefix2 n) cap)))(check-sat)(pop)
(push)(assert (distinct (prefix2 n) (+ busy (ite alloc 1 0) (- (ite settle 1 0)))))(check-sat)(pop)
; 6 selected transition cannot change any other slot.
(push)(assert (valid j))(assert (distinct idx j))(assert (or (distinct (select p2 j) (select p j)) (distinct (select g2 j) (select g j)) (distinct (select o2 j) (select o j))))(check-sat)(pop)
; 7,8,9 reject cross-slot, stale-generation, wrong-owner/caller (even matching generation).
(push)(assert (distinct token-slot idx))(assert (or retire settle))(check-sat)(pop)
(push)(assert (distinct token-gen (select g idx)))(assert (or retire settle))(check-sat)(pop)
(push)(assert (or (distinct token-owner (select o idx)) (distinct caller (select o idx))))(assert (or retire settle))(check-sat)(pop)
; 10 retirement preserves charge; 11 receipt pending prevents reuse.
(push)(assert retire)(assert (distinct (prefix2 n) busy))(check-sat)(pop)
(push)(assert (= (select p idx) 2))(assert alloc)(check-sat)(pop)
; 12 exhaustion, 13 close remains irreversible, 14 closed/full blocks allocation.
(push)(assert settle)(assert (= (select g idx) limit))(assert (distinct (select p2 idx) 3))(check-sat)(pop)
(push)(assert closed)(assert (not closed2))(check-sat)(pop)
(push)(assert (or closed (= busy cap)))(assert alloc)(check-sat)(pop)
; 15 denied operations stutter; 16 generation monotonic at any valid slot.
(push)(assert (not accepted))(assert (or (distinct p2 p) (distinct g2 g) (distinct o2 o) (distinct (prefix2 k) (select counts k)) (distinct closed2 closed)))(check-sat)(pop)
(push)(assert (valid j))(assert (< (select g2 j) (select g j)))(check-sat)(pop)
; 17 slot generation changes exactly once on allocation; 18 settled receipt cannot replay immediately.
(push)(assert alloc)(assert (distinct (select g2 idx) (+ (select g idx) 1)))(check-sat)(pop)
(push)(assert settle)(assert (= (select p2 idx) 2))(check-sat)(pop)
; 19..24 feasible local witnesses (not full reachability claims).
(push)(assert alloc)(assert (= n 2))(assert (= cap 1))(assert (= busy 0))(check-sat)(pop)
(push)(assert retire)(assert closed)(check-sat)(pop)
(push)(assert settle)(assert closed)(assert (= busy cap))(check-sat)(pop)
(push)(assert alloc)(assert (= (select g idx) (- limit 1)))(check-sat)(pop)
(push)(assert settle)(assert (= (select g idx) limit))(check-sat)(pop)
(push)(assert (valid idx))(assert (valid token-slot))(assert (distinct token-slot idx))(assert (= token-gen (select g idx)))(assert (= token-owner (select o idx)))(assert (= caller (select o idx)))(assert (= (select p idx) 2))(assert (= op 2))(assert (not accepted))(check-sat)(pop)

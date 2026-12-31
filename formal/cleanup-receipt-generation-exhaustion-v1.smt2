; Cleanup receipt generation exhaustion, fixed-width 64-bit refinement.
; Abstract single slot; unique invocation IDs are an external precondition.
; Generation 0 is reserved; no wrap/reuse after UINT64_MAX.
(set-logic QF_BV)
(declare-const generation (_ BitVec 64))
(declare-const receipt (_ BitVec 64))
(declare-const active Bool)
(declare-const retired Bool)
(declare-const request Bool)
(declare-const settle_request Bool)
(define-fun maxgen () (_ BitVec 64) #xffffffffffffffff)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun invariant ((g (_ BitVec 64)) (a Bool) (r Bool)) Bool
  (and (=> a (and (not r) (distinct g zero)))
       (=> r (and (not a) (= g maxgen)))))
; 1. Initial empty slot.
(push) (assert (not (invariant zero false false))) (check-sat) (pop)
(assert (invariant generation active retired))
(define-fun admit () Bool (and request (not active) (not retired) (distinct generation maxgen)))
(define-fun exhaust () Bool (and request (not active) (not retired) (= generation maxgen)))
(define-fun settle () Bool (and settle_request active (= receipt generation)))
(define-fun next_generation () (_ BitVec 64) (ite admit (bvadd generation one) generation))
(define-fun next_active () Bool (ite admit true (ite settle false active)))
(define-fun next_retired () Bool (or retired exhaust))
; 2. State invariant inductive.
(push) (assert (not (invariant next_generation next_active next_retired))) (check-sat) (pop)
; 3. Generations strictly increase on every new claim.
(push) (assert admit) (assert (not (bvugt next_generation generation))) (check-sat) (pop)
; 4. No wrap into reserved zero on admission.
(push) (assert admit) (assert (= next_generation zero)) (check-sat) (pop)
; 5. Active slot cannot be reused even if a completion races a claim.
(push) (assert active) (assert admit) (check-sat) (pop)
; 6. Exhausted slot is retired and not reactivated.
(push) (assert request) (assert (not active)) (assert (= generation maxgen))
(assert (or (not next_retired) next_active admit)) (check-sat) (pop)
; 7. Permanently retired slot never changes generation or activity.
(push) (assert retired)
(assert (or (not next_retired) next_active (distinct next_generation generation))) (check-sat) (pop)
; 8. Receipt mismatch cannot settle.
(push) (assert settle_request) (assert (distinct receipt generation)) (assert settle) (check-sat) (pop)
; 9. No older-generation receipt can authorize settlement of the next active slot.
(push) (assert admit) (assert (bvule receipt generation))
(assert (= receipt next_generation)) (check-sat) (pop)
; 10. Last-generation valid completion cannot be suppressed by a concurrent reuse request.
(push) (assert active) (assert request) (assert settle_request)
(assert (= generation maxgen)) (assert (= receipt generation))
(assert (or (not settle) next_active)) (check-sat) (pop)
; 11. No generation changes without admission.
(push) (assert (not admit)) (assert (distinct next_generation generation)) (check-sat) (pop)
; SAT controls: first claim, final claim, exhaustion, stale rejection, valid final settlement.
(push) (assert (= generation zero)) (assert admit) (check-sat) (pop)
(push) (assert (= generation #xfffffffffffffffe)) (assert admit) (assert (= next_generation maxgen)) (check-sat) (pop)
(push) (assert exhaust) (assert next_retired) (check-sat) (pop)
(push) (assert active) (assert settle_request) (assert (distinct receipt generation)) (assert (not settle)) (check-sat) (pop)
(push) (assert (= generation maxgen)) (assert settle) (assert (not next_active)) (check-sat) (pop)

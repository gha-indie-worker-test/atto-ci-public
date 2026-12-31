; Serialized dual-budget accounting for replacement of actor-owned storage.
; T and P include the old allocation, which remains live until retirement.
; Model assumes immutable ownership, exact charges, and physical quiescence.
(set-logic QF_LIA)
(declare-const T Int)
(declare-const P Int)
(declare-const TC Int)
(declare-const PC Int)
(declare-const old Int)
(declare-const fresh Int)
(declare-const allocated Bool)
(declare-const quiescent Bool)
(define-fun inv () Bool
  (and (< 0 old) (< 0 fresh) (<= old T) (<= T P)
       (<= T TC) (<= P PC) (<= TC 4294967295) (<= PC 4294967295)))
(define-fun room () Bool
  (and (<= fresh (- TC T)) (<= fresh (- PC P))))
(define-fun admitted () Bool (and room allocated))
(define-fun peakT () Int (ite admitted (+ T fresh) T))
(define-fun peakP () Int (ite admitted (+ P fresh) P))
(define-fun retire () Bool (and admitted quiescent))
(define-fun endT () Int (ite retire (- peakT old) peakT))
(define-fun endP () Int (ite retire (- peakP old) peakP))
; 1: both quotas hold throughout the replacement, not just at steady state.
(push) (assert inv)
(assert (not (and (<= 0 peakT) (<= peakT TC) (<= peakT peakP) (<= peakP PC))))
(check-sat) (pop)
; 2: retirement preserves both quotas and the process/tenant relation.
(push) (assert inv)
(assert (not (and (<= 0 endT) (<= endT TC) (<= endT endP) (<= endP PC))))
(check-sat) (pop)
; 3: denial or allocation failure leaves both counters unchanged.
(push) (assert inv) (assert (not admitted))
(assert (or (not (= endT T)) (not (= endP P)))) (check-sat) (pop)
; 4: a successful allocation retains its entire charge until quiescence.
(push) (assert inv) (assert admitted) (assert (not quiescent))
(assert (or (not (= endT (+ T fresh))) (not (= endP (+ P fresh)))))
(check-sat) (pop)
; 5: after quiescent retirement the old charge is removed from both budgets.
(push) (assert inv) (assert retire)
(assert (or (not (= endT (+ (- T old) fresh))) (not (= endP (+ (- P old) fresh)))))
(check-sat) (pop)
; 6: admission at both exact limits remains possible.
(push) (assert inv) (assert allocated)
(assert (= fresh (- TC T))) (assert (= fresh (- PC P)))
(assert (not admitted)) (check-sat) (pop)
; 7: the replacement does not change charges for other tenants.
(push) (assert inv) (assert (not (= (- endP endT) (- P T))))
(check-sat) (pop)
; 8: a net-only admission check is insufficient for peak accounting.
(push) (assert inv)
(assert (<= (+ (- T old) fresh) TC)) (assert (<= (+ (- P old) fresh) PC))
(assert (not room)) (check-sat) (pop)
; 9: a single-budget check can admit a replacement over the other limit.
(push) (assert inv) (assert (<= fresh (- TC T))) (assert (> (+ P fresh) PC))
(check-sat) (pop)
; 10: failure after charging only one level violates cross-level conservation.
(push) (assert inv) (assert room) (assert (not allocated))
(assert (not (= (- P (+ T fresh)) (- P T)))) (check-sat) (pop)
; 11: retiring before quiescence would under-account retained storage.
(push) (assert inv) (assert admitted) (assert (not quiescent))
(assert (not (= (- peakT old) (+ T fresh)))) (check-sat) (pop)

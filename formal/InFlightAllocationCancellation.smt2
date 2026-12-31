; One charged two-component scope, arbitrary serialized interleavings.
; Trusted completions report whether native allocation/free actually occurred.
; Phase: 0 inactive; 1 unstarted; 2 allocation in flight; 3 live;
; 4 release in flight; 5 confirmed terminal (failed, abandoned, or freed).
; The complete vector remains charged until both components settle.
(set-logic QF_LIA)
(declare-const charged Bool)
(declare-const closed Bool)
(declare-const published Bool)
(declare-const p0 Int)
(declare-const p1 Int)
(declare-const op Int)
(declare-const target Int)
; op 0 issue, 1 success, 2 failure, 3 abandon, 4 release,
; 5 confirmation, 6 cancel, 7 publish, 8 retire publication, 9 refund.
(define-fun inv ((c Bool) (k Bool) (v Bool) (x Int) (y Int)) Bool
 (and (<= 0 x) (<= x 5) (<= 0 y) (<= y 5)
      (= c (> x 0)) (= c (> y 0))
      (=> v (and c (= x 3) (= y 3)))
      (=> (not c) (and k (not v)))
      (=> (or (= x 4) (= y 4)) (and k (not v)))))
(assert (inv charged closed published p0 p1))
(assert (and (<= 0 op) (<= op 9) (<= 0 target) (<= target 1)))
(define-fun p () Int (ite (= target 0) p0 p1))
(define-fun issue () Bool (and charged (not closed) (not published) (= op 0) (= p 1)))
(define-fun success () Bool (and charged (= op 1) (= p 2)))
(define-fun failure () Bool (and charged (= op 2) (= p 2)))
(define-fun abandon () Bool (and charged closed (= op 3) (= p 1)))
(define-fun release () Bool (and charged closed (not published) (= op 4) (= p 3)))
(define-fun confirm () Bool (and charged (= op 5) (= p 4)))
(define-fun cancel () Bool (and charged (= op 6)))
(define-fun publish () Bool (and charged (not closed) (not published) (= op 7) (= p0 3) (= p1 3)))
(define-fun retire () Bool (and charged closed published (= op 8)))
(define-fun refund () Bool (and charged closed (not published) (= op 9) (= p0 5) (= p1 5)))
(define-fun component () Bool (or issue success failure abandon release confirm))
(define-fun nextphase () Int (ite issue 2 (ite success 3 (ite release 4 5))))
(define-fun nc () Bool (and charged (not refund)))
(define-fun nk () Bool (or closed cancel))
(define-fun nv () Bool (or publish (and published (not retire))))
(define-fun n0 () Int (ite refund 0 (ite (and component (= target 0)) nextphase p0)))
(define-fun n1 () Int (ite refund 0 (ite (and component (= target 1)) nextphase p1)))
; inductive safety
(push)
(assert (not (inv nc nk nv n0 n1)))
(check-sat)
(pop)
; cancel never refunds
(push)
(assert (and cancel (or (distinct nc charged) (distinct n0 p0) (distinct n1 p1))))
(check-sat)
(pop)
; no issue after cancellation
(push)
(assert (and closed issue))
(check-sat)
(pop)
; no publication after cancellation
(push)
(assert (and closed publish))
(check-sat)
(pop)
; no partial publication
(push)
(assert (and publish (or (distinct p0 3) (distinct p1 3))))
(check-sat)
(pop)
; in-flight completion cannot lose charge
(push)
(assert (and charged (or (= p0 2) (= p1 2)) (not nc)))
(check-sat)
(pop)
; no release while guest publication live
(push)
(assert (and published release))
(check-sat)
(pop)
; no confirmation before release began
(push)
(assert (and confirm (distinct p 4)))
(check-sat)
(pop)
; only terminal components may refund
(push)
(assert (and refund (or (distinct p0 5) (distinct p1 5))))
(check-sat)
(pop)
; only selected component changes
(push)
(assert (and component (or (and (= target 0) (distinct n1 p1)) (and (= target 1) (distinct n0 p0)))))
(check-sat)
(pop)
; closure irreversible
(push)
(assert (and closed (not nk)))
(check-sat)
(pop)
; denied transitions preserve state
(push)
(assert (and (not (or component cancel publish retire refund)) (or (distinct nc charged) (distinct nk closed) (distinct nv published) (distinct n0 p0) (distinct n1 p1))))
(check-sat)
(pop)
; success after cancellation possible
(push)
(assert (and closed success (= p0 2) (= target 0) (= n0 3) nc))
(check-sat)
(pop)
; failure after cancellation possible
(push)
(assert (and closed failure (= p0 2) (= target 0) (= n0 5) nc))
(check-sat)
(pop)
; cancellation while published is possible
(push)
(assert (and cancel published nv nk nc))
(check-sat)
(pop)
; publication retirement possible
(push)
(assert (and retire (not nv) nc))
(check-sat)
(pop)
; complete refund possible
(push)
(assert (and refund (not nc) (= n0 0) (= n1 0)))
(check-sat)
(pop)
; abandon without allocating possible
(push)
(assert (and abandon (= n0 5) (= target 0) nc))
(check-sat)
(pop)

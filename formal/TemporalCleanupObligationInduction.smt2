; Eight one-shot affine loan obligations within one invocation.
; Abstract serialized transitions, no runtime exception routing or scheduler proof.
; Trusted identity and successful release are inputs. Failed release retains
; the obligation. A terminal exit is forbidden while any obligation remains.
(set-logic QF_BV)
(declare-const issued (_ BitVec 8))
(declare-const active (_ BitVec 8))
(declare-const done (_ BitVec 8))
(declare-const phase (_ BitVec 2)) ; 0 running, 1 cleanup, 2 terminal
(declare-const id (_ BitVec 8))
(declare-const op (_ BitVec 3)) ; 0 acquire, 1 release, 2 unwind, 3 cancel, 4 finish
(declare-const authenticated Bool)
(declare-const release-ok Bool)
(define-fun subset ((a (_ BitVec 8)) (b (_ BitVec 8))) Bool (= (bvand a b) a))
(define-fun inv ((i (_ BitVec 8)) (a (_ BitVec 8)) (d (_ BitVec 8)) (p (_ BitVec 2))) Bool
 (and (= (bvor a d) i) (= (bvand a d) #x00) (bvule p #b10)
      (=> (= p #b10) (= a #x00))))
(assert (inv issued active done phase))
(assert (bvule id #x07))
(assert (bvule op #b100))
(define-fun bit () (_ BitVec 8) (bvshl #x01 id))
(define-fun fresh () Bool (= (bvand issued bit) #x00))
(define-fun present () Bool (distinct (bvand active bit) #x00))
(define-fun acquire () Bool (and (= op #b000) (= phase #b00) authenticated fresh))
(define-fun release () Bool (and (= op #b001) (distinct phase #b10) authenticated present release-ok))
(define-fun begin-cleanup () Bool (and (or (= op #b010) (= op #b011)) (= phase #b00)))
(define-fun finish () Bool (and (= op #b100) (distinct phase #b10) (= active #x00)))
(define-fun admitted () Bool (or acquire release begin-cleanup finish))
(define-fun i2 () (_ BitVec 8) (ite acquire (bvor issued bit) issued))
(define-fun a2 () (_ BitVec 8) (ite acquire (bvor active bit) (ite release (bvand active (bvnot bit)) active)))
(define-fun d2 () (_ BitVec 8) (ite release (bvor done bit) done))
(define-fun p2 () (_ BitVec 2) (ite finish #b10 (ite begin-cleanup #b01 phase)))
(define-fun changed () Bool (or (distinct i2 issued) (distinct a2 active) (distinct d2 done) (distinct p2 phase)))
; A strictly decreasing unsigned bitmask is a ranking function on each successful
; cleanup release; this does not assert that a release will ever succeed.
; 10 counterexample queries
(push)(assert (not (inv i2 a2 d2 p2)))(check-sat)(pop)
(push)(assert (not admitted))(assert changed)(check-sat)(pop)
(push)(assert (not (subset done d2)))(check-sat)(pop)
(push)(assert (distinct phase #b00))(assert acquire)(check-sat)(pop)
(push)(assert begin-cleanup)(assert (or (distinct a2 active) (distinct d2 done)))(check-sat)(pop)
(push)(assert (= phase #b01))(assert release)(assert (not (bvult a2 active)))(check-sat)(pop)
(push)(assert (= phase #b10))(assert changed)(check-sat)(pop)
(push)(assert (not authenticated))(assert (or acquire release))(check-sat)(pop)
(push)(assert (not release-ok))(assert (= op #b001))(assert changed)(check-sat)(pop)
(push)(assert (distinct (bvand done bit) #x00))(assert (or release acquire))(check-sat)(pop)
; Five negative/positive controls: premature exit, failed release, repeat
; release, valid progress, zero-obligation finish.
(push)(assert (= phase #b01))(assert (distinct active #x00))(assert (= op #b100))(assert (not finish))(check-sat)(pop)
(push)(assert (= phase #b01))(assert (= op #b001))(assert present)(assert authenticated)(assert (not release-ok))(assert (not changed))(check-sat)(pop)
(push)(assert (= op #b001))(assert authenticated)(assert release-ok)(assert (distinct (bvand done bit) #x00))(assert (not release))(check-sat)(pop)
(push)(assert (= phase #b01))(assert release)(assert (= a2 #x00))(check-sat)(pop)
(push)(assert (= phase #b01))(assert finish)(assert (= p2 #b10))(check-sat)(pop)

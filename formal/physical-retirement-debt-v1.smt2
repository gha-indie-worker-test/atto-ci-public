; MODEL_ONLY: serialized aggregate physical retirement, not concrete resource identity.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const q Int)
(declare-const h Int)
(declare-const e Int)
(declare-const c Int)
(declare-const stopped Bool)
(declare-const noticed Bool)
(declare-const retired Bool)
(declare-const qn Int)
(declare-const hn Int)
(declare-const en Int)
(declare-const cn Int)
(declare-const sn Bool)
(declare-const nn Bool)
(declare-const rn Bool)
(declare-const op Int)
(define-fun inv ((a Int)(b Int)(p Int)(k Int)(s Bool)(v Bool)(t Bool)) Bool
 (and (> n 0) (>= a 0) (>= b 0) (>= p 0) (>= k 0)
      (<= (+ a b k) n) (<= p n) (=> s (= a 0))
      (=> v (and s (= (+ a b p k) 0))) (=> t v)))
(define-fun next ((a Int)(b Int)(p Int)(k Int)(s Bool)(v Bool)(t Bool)) Bool
 (and (= qn a)(= hn b)(= en p)(= cn k)(= sn s)(= nn v)(= rn t)))
(define-fun empty () Bool (= (+ q h e c) 0))
(define-fun logical-empty () Bool (= (+ q h) 0))
; Cleanup debt is created by a handler returning, and discharged separately.
; External pins may outlive all logical work.
(define-fun debt () Int (+ (* 2 q) (* 2 h) e c))
(define-fun debt-next () Int (+ (* 2 qn) (* 2 hn) en cn))
(define-fun step () Bool (or
 (and (= op 0) (not stopped) (< (+ q h c) n) (next (+ q 1) h e c stopped noticed retired))
 (and (= op 1) (not stopped) (> q 0) (next (- q 1) (+ h 1) e c stopped noticed retired))
 (and (= op 2) (not stopped) (< e n) (next q h (+ e 1) c stopped noticed retired))
 (and (= op 3) (> h 0) (next q (- h 1) e (+ c 1) stopped noticed retired))
 (and (= op 4) (> e 0) (next q h (- e 1) c stopped noticed retired))
 (and (= op 5) (> c 0) (next q h e (- c 1) stopped noticed retired))
 (and (= op 6) (not stopped) (next 0 h e c true noticed retired))
 (and (= op 7) stopped empty (not noticed) (next q h e c stopped true retired))
 (and (= op 8) noticed (not retired) (next q h e c stopped noticed true))
 (and (= op 9) (next q h e c stopped noticed retired))))
; 1 initial state, 2 induction.
(push)(assert (> n 0))(assert (not (inv 0 0 0 0 false false false)))(check-sat)(pop)
(assert (inv q h e c stopped noticed retired))
(push)(assert step)(assert (not (inv qn hn en cn sn nn rn)))(check-sat)(pop)
; 3 STOP fences admission, claim, and new external pins.
(push)(assert step)(assert stopped)(assert (or (not sn) (<= op 2)))(check-sat)(pop)
; 4 STOP preserves handler, external pin and cleanup obligations.
(push)(assert step)(assert (= op 6))(assert (or (distinct hn h)(distinct en e)(distinct cn c)))(check-sat)(pop)
; 5 no premature terminal notice or retirement.
(push)(assert step)(assert nn)(assert (distinct (+ qn hn en cn) 0))(check-sat)(pop)
(push)(assert step)(assert rn)(assert (not nn))(check-sat)(pop)
; 7 debt never increases after STOP, 8 strict progress when discharge occurs.
(push)(assert step)(assert stopped)(assert (> debt-next debt))(check-sat)(pop)
(push)(assert step)(assert stopped)(assert (or (= op 3)(= op 4)(= op 5)))(assert (>= debt-next debt))(check-sat)(pop)
; 9 retired is absorbing.
(push)(assert step)(assert retired)(assert (or (not rn)(not nn)(not sn)(distinct debt-next debt)))(check-sat)(pop)
; 10 positive stopped debt has an abstract discharge enabled.
(push)(assert stopped)(assert (> debt 0))(assert (not (or (> h 0)(> e 0)(> c 0))))(check-sat)(pop)
; Nonvacuity: logical drain with external pin, logical drain with cleanup,
; handler returns after STOP, notification, physical retirement.
(push)(assert stopped)(assert logical-empty)(assert (> e 0))(assert (not empty))(check-sat)(pop)
(push)(assert stopped)(assert logical-empty)(assert (> c 0))(assert (not empty))(check-sat)(pop)
(push)(assert stopped)(assert step)(assert (= op 3))(check-sat)(pop)
(push)(assert step)(assert (= op 7))(check-sat)(pop)
(push)(assert step)(assert (= op 8))(check-sat)(pop)
; Mutations: use logical empty for notice, drop pin at STOP, retire before notice.
(push)(assert stopped)(assert logical-empty)(assert (> e 0))(assert (next q h e c stopped true retired))(assert (not (inv qn hn en cn sn nn rn)))(check-sat)(pop)
(push)(assert (not stopped))(assert (> e 0))(assert (next 0 h 0 c true noticed retired))(assert (distinct en e))(check-sat)(pop)
(push)(assert stopped)(assert (not noticed))(assert (next q h e c stopped noticed true))(assert (not (inv qn hn en cn sn nn rn)))(check-sat)(pop)

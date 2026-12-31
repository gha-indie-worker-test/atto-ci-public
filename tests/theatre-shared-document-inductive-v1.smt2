; Single-producer, one event per edit abstraction. Unbounded integer reasoning
; with explicit finite counter bounds. a is a contiguous acknowledged prefix,
; not the greatest individually observed receipt. Authentication is an abstract
; trusted input; no storage, transport, authentication mechanism or CRDT proof.
(set-logic QF_LIA)
(declare-const limit Int)
(declare-const r Int)
(declare-const a Int)
(declare-const f Int)
(declare-const s Int)
(declare-const c Int)
(declare-const e Int)
(declare-const g Int)
(declare-const rn Int)
(declare-const an Int)
(declare-const fn Int)
(declare-const sn Int)
(declare-const cn Int)
(declare-const en Int)
(declare-const gn Int)
(declare-const seq Int)
(declare-const base Int)
(declare-const te Int)
(declare-const tg Int)
(declare-const settlement_authorized Bool)
(define-fun inv ((r Int)(a Int)(f Int)(s Int)(c Int)(e Int)(g Int)) Bool
  (and (> limit 0) (<= 0 f a r limit) (<= f s r) (<= 0 c r) (<= 1 e limit) (<= 1 g limit)))
(define-fun old () Bool (inv r a f s c e g))
(define-fun new () Bool (inv rn an fn sn cn en gn))
(define-fun fence () Bool (and (= te e) (= tg g)))
(define-fun commit () Bool (and fence (= seq (+ r 1)) (= base r) (< r limit)))
(define-fun replay () Bool (and fence (< f seq) (<= seq r)))
(define-fun unchanged () Bool (and (= rn r) (= an a) (= fn f) (= sn s) (= cn c) (= en e) (= gn g)))
(define-fun step () Bool
  (or unchanged
      (and commit (= rn (+ r 1)) (= an a) (= fn f) (= sn s) (= cn c) (= en e) (= gn g))
      (and replay (= rn r) (= an (ite (= seq (+ a 1)) seq a)) (= fn f) (= sn s) (= cn c) (= en e) (= gn g))
      (and settlement_authorized (= rn r) (= an a) (<= f fn a) (<= fn s) (= sn s) (= cn c) (= en e) (= gn g))
      (and (= rn r) (= an a) (= fn f) (= sn r) (= cn c) (= en e) (= gn g))
      (and (= rn r) (= an a) (= fn f) (= sn s) (= cn (ite (< c s) s (+ c 1))) (< c r) (= en e) (= gn g))
      (and (= rn r) (= an a) (= fn f) (= sn s) (= cn c) (= en e) (= gn (+ g 1)) (< g limit))
      (and (= rn r) (= an a) (= fn f) (= sn s) (= cn c) (= en (+ e 1)) (= gn (+ g 1)) (< e limit) (< g limit))))
; 1: base case
(push)(assert (> limit 0))(assert (not (inv 0 0 0 0 0 1 1)))(check-sat)(pop)
; 2: induction over all abstract transitions
(push)(assert old)(assert step)(assert (not new))(check-sat)(pop)
; 3: obsolete placement epoch cannot commit
(push)(assert old)(assert commit)(assert (< te e))(check-sat)(pop)
; 4: obsolete activation generation cannot commit
(push)(assert old)(assert commit)(assert (< tg g))(check-sat)(pop)
; 5: expired sequence cannot replay or commit
(push)(assert old)(assert (<= seq f))(assert (or replay commit))(check-sat)(pop)
; 6: stale base cannot commit
(push)(assert old)(assert commit)(assert (< base r))(check-sat)(pop)
; 7: exhausted revision cannot commit
(push)(assert old)(assert (= r limit))(assert commit)(check-sat)(pop)
; 8: checkpoint alone cannot advance settlement (explicit branch)
(push)(assert old)(assert (= sn r))(assert (= fn f))(assert (> fn f))(check-sat)(pop)
; 9: an individually replayed later receipt cannot advance the contiguous prefix
(push)(assert old)(assert replay)(assert (> seq (+ a 1)))(assert (= an (ite (= seq (+ a 1)) seq a)))(assert (> an a))(check-sat)(pop)
; 10: without settlement authority no transition can advance the floor
(push)(assert old)(assert step)(assert (not settlement_authorized))(assert (> fn f))(check-sat)(pop)
; Negative controls: each removed guard admits a witness.
(push)(assert old)(assert (< te e))(assert (= tg g))(assert (= seq (+ r 1)))(assert (= base r))(assert (< r limit))(check-sat)(pop)
(push)(assert old)(assert (< tg g))(assert (= te e))(assert (= seq (+ r 1)))(assert (= base r))(assert (< r limit))(check-sat)(pop)
(push)(assert old)(assert fence)(assert (<= seq f))(assert (<= 1 seq r))(check-sat)(pop)
(push)(assert old)(assert fence)(assert (= seq (+ r 1)))(assert (< base r))(assert (< r limit))(check-sat)(pop)
(push)(assert old)(assert (= r limit))(assert (= rn (+ r 1)))(assert (> rn limit))(check-sat)(pop)
(push)(assert old)(assert (= sn r))(assert (= fn r))(assert (> fn a))(check-sat)(pop)
; early ACK and client gap controls (bounds alone do not establish prefix bytes)
(push)(assert old)(assert (= an (+ r 1)))(assert (> an r))(check-sat)(pop)
(push)(assert old)(assert (= cn (+ c 2)))(assert (<= cn r))(assert (>= c s))(check-sat)(pop)
; Missing contiguous ACK and settlement authorization guards admit witnesses.
(push)(assert old)(assert replay)(assert (> seq (+ a 1)))(assert (= an seq))(assert (> an a))(check-sat)(pop)
(push)(assert old)(assert (not settlement_authorized))(assert (<= f fn a))(assert (<= fn s))(assert (> fn f))(check-sat)(pop)

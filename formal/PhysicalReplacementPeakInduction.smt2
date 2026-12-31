; One-step inductive obligations for a physical replacement transaction.
; Arbitrary mathematical integer sizes, caps and peer charges. One ledger.
; Reservation and reclamation are linearized by the ledger; this does not
; prove allocator success, native free, or integration of two separate ledgers.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const peer Int)
(declare-const old Int)
(declare-const new Int)
(declare-const used Int)
(assert (and (>= cap 0) (>= peer 0) (>= old 0) (> new old)
             (= used (+ peer old)) (<= used cap)))
(define-fun peak () Int (+ used new))
(define-fun final () Int (+ peer new))
(define-fun admits () Bool (<= new (- cap used)))
; P1: full replacement admission implies peak and final cap.
(push)(assert admits)(assert (or (> peak cap) (> final cap)))(check-sat)(pop)
; P2: admission equivalent to mathematical peak bound.
(push)(assert (distinct admits (<= peak cap)))(check-sat)(pop)
; P3: after staging, live old+new+peer remains exactly charged.
(declare-const staged Int)
(push)(assert admits)(assert (= staged (+ used new)))
(assert (or (distinct staged (+ peer old new)) (> staged cap)))(check-sat)(pop)
; P4: allocation/preparation failure restores charge without underflow.
(push)(assert admits)(assert (= staged peak))
(assert (or (< (- staged new) 0) (distinct (- staged new) used)))(check-sat)(pop)
; P5: successful physical free of old slab restores exact final charge.
(push)(assert admits)(assert (= staged peak))
(assert (or (< (- staged old) 0) (distinct (- staged old) final) (> (- staged old) cap)))(check-sat)(pop)
; P6: a second concurrent reservation cannot violate the cap when
; it is admitted against the already charged peak, independent of peer identity.
(declare-const other Int)
(push)(assert admits)(assert (> other 0))(assert (<= other (- cap peak)))
(assert (> (+ peak other) cap))(check-sat)(pop)
; P7: failed reservation leaves charge invariant; old allocation remains live.
(declare-const denied Int)
(push)(assert (not admits))(assert (= denied used))
(assert (or (distinct denied (+ peer old)) (> denied cap)))(check-sat)(pop)
; Controls: final-fit delta admission can exceed the peak.
(push)(assert (<= (- new old) (- cap used)))(assert (> peak cap))(check-sat)(pop)
; Concrete counterexample: 4KiB old, 8KiB new, 8KiB limit.
(push)(assert (= peer 0))(assert (= old 4096))(assert (= new 8192))(assert (= cap 8192))
(assert (<= (- new old) (- cap used)))(assert (> peak cap))(check-sat)(pop)
; Early old refund undercharges live old+new; another reserve may overcommit.
(push)(assert (> old 0))(assert admits)(assert (> other 0))
(assert (<= other (- cap final)))(assert (> (+ peak other) cap))(check-sat)(pop)
; A duplicated post-reclaim old refund undercharges final live bytes.
(push)(assert (> old 0))(assert admits)(assert (< (- final old) final))(check-sat)(pop)

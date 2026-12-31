; Arbitrary peer aggregate, one selected owner, one pool projection.
; Assumes exact nonnegative peer sums and serialized authenticated transitions.
; Does not prove allocator authenticity, finite-slot admission, or memory ordering.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const debt Int)
(declare-const backing Int)
(declare-const peerDebt Int)
(declare-const peerBacking Int)
(declare-const op Int)
(declare-const n Int)
(declare-const auth Bool)
(define-fun inv ((d Int) (b Int) (pd Int) (pb Int)) Bool
 (and (<= 0 b d) (<= 0 pb pd) (<= (+ d pd) cap)))
(assert (inv debt backing peerDebt peerBacking))
; 0 reserve, 1 allocate, 2 free, 3 settle, 4 peer transition.
(define-fun reserve () Bool (and (= op 0) auth (= debt 0) (> n 0) (<= n (- cap peerDebt))))
(define-fun allocate () Bool (and (= op 1) auth (> n 0) (<= n (- debt backing))))
(define-fun release () Bool (and (= op 2) auth (> n 0) (<= n backing)))
(define-fun settle () Bool (and (= op 3) auth (> debt 0) (= backing 0)))
(declare-const nextPeerDebt Int)
(declare-const nextPeerBacking Int)
(define-fun peer () Bool (and (= op 4) auth (<= 0 nextPeerBacking nextPeerDebt) (<= (+ debt nextPeerDebt) cap)))
(define-fun D () Int (ite reserve n (ite settle 0 debt)))
(define-fun B () Int (+ backing (ite allocate n 0) (ite release (- n) 0)))
(define-fun PD () Int (ite peer nextPeerDebt peerDebt))
(define-fun PB () Int (ite peer nextPeerBacking peerBacking))
; Initialization, inductiveness, aggregate bounds, no premature refund.
(push)(assert (>= cap 0))(assert (not (inv 0 0 0 0)))(check-sat)(pop)
(push)(assert (not (inv D B PD PB)))(check-sat)(pop)
(push)(assert (> (+ B PB) cap))(check-sat)(pop)
(push)(assert (> backing 0))(assert (< D debt))(check-sat)(pop)
; Free alone cannot refund; peer transition cannot modify selected owner.
(push)(assert release)(assert (distinct D debt))(check-sat)(pop)
(push)(assert peer)(assert (or (distinct D debt) (distinct B backing)))(check-sat)(pop)
; Unauthorized transitions stutter, settlement exact.
(push)(assert (not auth))(assert (or (distinct D debt) (distinct B backing) (distinct PD peerDebt) (distinct PB peerBacking)))(check-sat)(pop)
(push)(assert settle)(assert (distinct (- (+ debt peerDebt) (+ D PD)) debt))(check-sat)(pop)
; Controls: actual peer changes while selected backing exists; exact settle.
(push)(assert peer)(assert (> backing 0))(assert (> PD peerDebt))(assert (> PB peerBacking))(check-sat)(pop)
(push)(assert settle)(assert (> peerBacking 0))(assert (= D 0))(check-sat)(pop)
; Defect witnesses: early refund and peer admission ignoring selected debt.
(push)(assert (> backing 0))(assert (not (inv 0 backing peerDebt peerBacking)))(check-sat)(pop)
(push)(assert (> debt 0))(assert (<= 0 nextPeerBacking nextPeerDebt cap))(assert (> (+ debt nextPeerDebt) cap))(check-sat)(pop)

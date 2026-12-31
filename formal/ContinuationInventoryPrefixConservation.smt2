; Arbitrary finite receipt inventory and arbitrary pool projection.
; One atomic authenticated subject transition; immutable cost for each receipt.
; A pointwise prefix-fold lemma proves accounting for any finite inventory size
; by induction on prefix length. Apply the lemma independently to every pool;
; reserve authorization assumes the all-pool admission guard is atomic.
; No allocator, scheduler, generation-reuse, or liveness theorem.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const subject Int)
(declare-const k Int)
(declare-const cap Int)
(declare-const amount Int)
(declare-const used Int)
(declare-const old Int)
(declare-const op Int)
(declare-const auth Bool)
(declare-const sealed Bool)
(declare-const allPoolsFit Bool)
; phases 0 vacant, 1 queued, 2 executing, 3 release pending,
; 4 released, 5 permanent failed-release debt.
(define-fun held ((s Int)) Bool (or (and (<= 1 s) (<= s 3)) (= s 5)))
(define-fun charge ((s Int)) Int (ite (held s) amount 0))
(define-fun reserve () Bool (and (= op 0) auth (= old 0) (not sealed) allPoolsFit (<= (+ used amount) cap)))
(define-fun claim () Bool (and (= op 1) auth (= old 1) (not sealed)))
(define-fun beginRelease () Bool (and (= op 2) auth (or (= old 1) (= old 2))))
(define-fun confirm () Bool (and (= op 3) auth (= old 3)))
(define-fun fail () Bool (and (= op 4) auth (= old 3)))
(define-fun next () Int (ite reserve 1 (ite claim 2 (ite beginRelease 3 (ite confirm 4 (ite fail 5 old))))))
(define-fun delta () Int (- (charge next) (charge old)))
(define-fun after () Int (+ used delta))
(define-fun inv ((state Int) (total Int)) Bool
 (and (<= 0 state) (<= state 5) (<= 0 amount) (<= (charge state) total) (<= total cap)
      (<= 0 cap) (<= cap 18446744073709551615)))
(assert (and (> N 0) (<= 0 subject) (< subject N) (<= 0 k) (< k N)
             (<= 0 op) (<= op 4) (inv old used)))
; Prefix fold: S(j) sums contributions for receipt indices <j.
; Only subject changes. Define S'(j)=S(j)+delta if subject<j.
(declare-const prefix Int)
(declare-const entry Int)
(define-fun oldEntry () Int (ite (= k subject) (charge old) entry))
(define-fun newEntry () Int (ite (= k subject) (charge next) entry))
(define-fun newPrefix ((j Int) (s Int)) Int (+ s (ite (< subject j) delta 0)))
; 1. Base at empty prefix.
(push)(assert (distinct (newPrefix 0 0) 0))(check-sat)(pop)
; 2. Inductive recurrence, arbitrary k. Old S(k+1)=prefix+oldEntry.
(push)(assert (distinct (newPrefix (+ k 1) (+ prefix oldEntry)) (+ (newPrefix k prefix) newEntry)))(check-sat)(pop)
; 3. At N the fold is exactly the updated global charge.
(push)(assert (distinct (newPrefix N used) after))(check-sat)(pop)
; 4. Per-pool invariant preserved.
(push)(assert (not (inv next after)))(check-sat)(pop)
; 5. Untargeted receipt contribution unchanged.
(push)(assert (distinct k subject))(assert (distinct oldEntry newEntry))(check-sat)(pop)
; 6. Failed release preserves charge.
(push)(assert fail)(assert (or (distinct next 5) (distinct after used)))(check-sat)(pop)
; 7. Quarantine absorbing for all local operations.
(push)(assert (= old 5))(assert (or (distinct next old) (distinct after used)))(check-sat)(pop)
; 8. Only confirmed physical release can reduce usage.
(push)(assert (< after used))(assert (not confirm))(check-sat)(pop)
; 9. Auth denial stutters.
(push)(assert (not auth))(assert (or (distinct old next) (distinct used after)))(check-sat)(pop)
; 10. No partial reserve when another pool rejects.
(push)(assert (not allPoolsFit))(assert (= op 0))(assert (or (distinct next old) (distinct used after)))(check-sat)(pop)
; 11. STOP seals admission, not outstanding charge.
(push)(assert sealed)(assert (or reserve claim))(check-sat)(pop)
; 12. Confirm restores only the subject's charge, never peers.
(push)(assert confirm)(assert (distinct after (- used amount)))(check-sat)(pop)
; SAT nonvacuity witnesses.
(push)(assert reserve)(assert (= N 18446744073709551616))(assert (> amount 0))(check-sat)(pop)
(push)(assert fail)(assert (> amount 0))(assert (= used cap))(check-sat)(pop)
(push)(assert confirm)(assert (> amount 0))(assert (> after 0))(check-sat)(pop)
(push)(assert (= old 0))(assert (= op 0))(assert auth)(assert (not sealed))(assert (not allPoolsFit))(assert (<= (+ used amount) cap))(assert (not reserve))(check-sat)(pop)
; Incorrectly deleting quarantine credit violates the subject lower bound
; when no peer has credit. This is an explicit counterexample control.
(push)(assert fail)(assert (> amount 0))(assert (= used amount))(assert (not (inv 5 (- used amount))))(check-sat)(pop)

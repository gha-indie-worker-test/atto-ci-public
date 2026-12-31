; Candidate abstract zero-copy charge transfer: sender local -> receiver mailbox.
; One serialized transition, distinct actors, authenticated unique live allocation,
; and exact allocation size assumed. Aggregate accounting is not token authentication,
; actual heap transfer, physical reclamation, weak-memory, or guest proof.
(set-logic QF_LIA)
(declare-const senderCap Int)
(declare-const receiverCap Int)
(declare-const runtimeCap Int)
(declare-const senderLocal Int)
(declare-const senderMail Int)
(declare-const receiverLocal Int)
(declare-const receiverMail Int)
(declare-const other Int)
(declare-const bytes Int)
(declare-const senderLive Bool)
(declare-const receiverLive Bool)
(declare-const authorized Bool)
(declare-const uniqueOwned Bool)
(define-fun maxI64 () Int 9223372036854775807)
(define-fun invariant ((sl Int) (sm Int) (rl Int) (rm Int)) Bool
  (and (<= 0 sl) (<= 0 sm) (<= 0 rl) (<= 0 rm)
       (<= (+ sl sm) senderCap) (<= (+ rl rm) receiverCap)
       (<= (+ other sl sm rl rm) runtimeCap)))
(assert (and (<= 0 senderCap) (<= senderCap runtimeCap)
             (<= 0 receiverCap) (<= receiverCap runtimeCap)
             (<= runtimeCap maxI64) (<= 0 other)
             (<= 1 bytes) (<= bytes maxI64)))
(assert (invariant senderLocal senderMail receiverLocal receiverMail))
(define-fun used () Int (+ other senderLocal senderMail receiverLocal receiverMail))
(define-fun room () Int (- receiverCap receiverLocal receiverMail))
(define-fun admitted () Bool
  (and senderLive receiverLive authorized uniqueOwned (<= bytes senderLocal) (<= bytes room)))
(define-fun nextSender () Int (ite admitted (- senderLocal bytes) senderLocal))
(define-fun nextReceiver () Int (ite admitted (+ receiverMail bytes) receiverMail))
(define-fun nextUsed () Int (+ other nextSender senderMail receiverLocal nextReceiver))
; 1. Inductive preservation of both actor caps and global cap.
(push)(assert (not (invariant nextSender senderMail receiverLocal nextReceiver)))(check-sat)(pop)
; 2. Global charge remains exactly unchanged, even when runtime is full.
(push)(assert (distinct nextUsed used))(check-sat)(pop)
; 3. Reject without modifying either actor charge.
(push)(assert (not admitted))(assert (or (distinct nextSender senderLocal) (distinct nextReceiver receiverMail)))(check-sat)(pop)
; 4. Exact debit and credit; unrelated charges are framed by definition.
(push)(assert admitted)(assert (or (distinct (- senderLocal nextSender) bytes) (distinct (- nextReceiver receiverMail) bytes)))(check-sat)(pop)
; 5. No unauthorized, nonunique, or non-live move.
(push)(assert admitted)(assert (not (and senderLive receiverLive authorized uniqueOwned)))(check-sat)(pop)
; 6. All computed fields and aggregate fit signed i64.
(push)(assert (or (< room 0) (> room maxI64) (< nextSender 0) (> nextSender maxI64) (< nextReceiver 0) (> nextReceiver maxI64) (< nextUsed 0) (> nextUsed maxI64)))(check-sat)(pop)
; 7. Exact full-runtime and receiver-cap success is reachable (no double charge).
(push)(assert admitted)(assert (= used runtimeCap))(assert (= (+ receiverLocal nextReceiver) receiverCap))(check-sat)(pop)
; 8. Mutant drops receiver-cap check; breaches receiver quota.
(push)(assert (and senderLive receiverLive authorized uniqueOwned (<= bytes senderLocal) (> bytes room)))(assert (> (+ receiverLocal receiverMail bytes) receiverCap))(check-sat)(pop)
; 9. Mutant omits debit while crediting destination; breaches full-runtime cap.
(push)(assert admitted)(assert (= used runtimeCap))(assert (> (+ used bytes) runtimeCap))(check-sat)(pop)
; 10. Mutant drops source-size check; negative debit possible.
(push)(assert (and senderLive receiverLive authorized uniqueOwned (<= bytes room) (> bytes senderLocal)))(assert (< (- senderLocal bytes) 0))(check-sat)(pop)
; 11. Mutant checks global free capacity for an existing allocation; rejects valid move.
(push)(assert admitted)(assert (= used runtimeCap))(assert (> bytes (- runtimeCap used)))(check-sat)(pop)
; 12. Rejected move with insufficient receiver space is reachable.
(push)(assert (and senderLive receiverLive authorized uniqueOwned (<= bytes senderLocal) (> bytes room) (not admitted)))(check-sat)(pop)

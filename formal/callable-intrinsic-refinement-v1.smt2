; Scoped mathematical model, NOT proof of production parser/compiler.
; Modes 0=readonly, 1=exclusive mutable, 2=consume, 3=share.
(set-logic ALL)
(declare-const mode Int)
(declare-const profile Bool)
(declare-const live Bool)
(declare-const unique Bool)
(declare-const writable Bool)
(declare-const frozen Bool)
(declare-const reader Bool)
(declare-const writer Bool)
(declare-const spelling Int) ; 0 mut, 1 mut!, 2 borrow! mut, 3 borrow! mut!
(declare-const attached Bool)
(declare-const sep Bool)
(declare-const duplicate Bool)
(define-fun valid-spelling () Bool
  (and (<= 0 spelling) (<= spelling 3) (not duplicate)
       (or (= spelling 0) (= spelling 2) (and attached sep))))
; Source-level authority contract, independent of spelling.
(define-fun source-admits () Bool
  (and profile (= mode 1) live unique writable (not frozen)
       (not reader) (not writer)))
; Candidate normalization: invalid spellings are not mutable operations.
(define-fun normalized () Int (ite valid-spelling 1 (- 1)))
(define-fun lowered-admits () Bool
  (and profile (= normalized mode) (= normalized 1) live unique writable
       (not frozen) (not (or reader writer))))
(push)
(assert valid-spelling)
(assert (not (= source-admits lowered-admits)))
(check-sat) ; UNSAT: same decision for admitted aliases
(pop)
(push)
(assert (not valid-spelling))
(assert lowered-admits)
(check-sat) ; UNSAT: malformed qualifier never admitted
(pop)
(push)
(assert lowered-admits)
(assert (or (not live) (not unique) (not writable) frozen reader writer (not (= mode 1))))
(check-sat) ; UNSAT: no rights escalation or conflicting loan
(pop)
; Mutants: drop declared authority check; drop active-loan check.
(push)
(assert valid-spelling)
(assert (and profile live unique writable (not frozen) (not reader) (not writer)))
(assert (= mode 0))
(assert (not source-admits))
(check-sat) ; SAT: readonly escalation counterexample
(pop)
(push)
(assert valid-spelling)
(assert (and profile (= mode 1) live unique writable (not frozen) (or reader writer)))
(assert (not source-admits))
(check-sat) ; SAT: loan bypass counterexample
(pop)
; Grouped call as one item of return sequence: earlier failure skips later items;
; an ownership-consuming call invalidates the owner before the final expression.
(declare-const prefix-ok Bool)
(declare-const call-ok Bool)
(declare-const suffix-ok Bool)
(declare-const owner-live Bool)
(declare-const consumes Bool)
(declare-const initial Int)
(declare-const delta Int)
(declare-const final-constant Int)
(define-fun direct-call-count () Int (ite prefix-ok 1 0))
(define-fun direct-suffix () Bool (and prefix-ok call-ok))
(define-fun direct-owner () Bool (and owner-live (not (and prefix-ok consumes))))
(define-fun direct-store () Int (ite prefix-ok (+ initial delta) initial))
(define-fun direct-returned () Bool (and direct-suffix suffix-ok))
; Explicit transitions for grouped bare invocation (one sequence item).
(define-fun stage () Int (ite prefix-ok (ite call-ok (ite suffix-ok 3 2) 1) 0))
(define-fun group-call-count () Int (ite (>= stage 1) 1 0))
(define-fun group-suffix () Bool (>= stage 2))
(define-fun group-owner () Bool (ite (and (>= stage 1) consumes) false owner-live))
(define-fun group-store () Int (ite (= stage 0) initial (+ initial delta)))
(define-fun group-returned () Bool (= stage 3))
(push)
(assert (or (not (= direct-call-count group-call-count))
            (not (= direct-suffix group-suffix))
            (not (= direct-owner group-owner))
            (not (= direct-store group-store))
            (not (= direct-returned group-returned))))
(check-sat) ; UNSAT: same abstract observable transition
(pop)
(push)
(assert group-suffix)
(assert consumes)
(assert group-owner)
(check-sat) ; UNSAT: no use of moved owner in later item
(pop)
(push)
(assert (not call-ok))
(assert group-suffix)
(check-sat) ; UNSAT: failed call cannot run suffix
(pop)
(push)
(assert prefix-ok)
(assert consumes)
(assert owner-live)
(assert (not group-owner))
(check-sat) ; SAT: mutant that preserves owner after consume differs
(pop)
(push)
(assert prefix-ok)
(assert call-ok)
(assert (not (= delta 0)))
(assert (not (= group-store initial)))
(check-sat) ; SAT: mutant skipping call effect differs
(pop)

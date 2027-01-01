; Proposed source-free negative-test qualification contract.
; This is not a proof of the .NET compiler or of any production CI implementation.
(set-logic QF_BV)
(declare-const executed Bool)
(declare-const identity_match Bool)
(declare-const exit_nonzero Bool)
(declare-const expected_diagnostic Bool)
(declare-const unrelated_diagnostic Bool)
(declare-const artifact_absent Bool)
(declare-const completed Bool)
; 0=NOT_EXECUTED, 1=UNQUALIFIED, 2=FAIL, 3=PASS
(define-fun verdict () (_ BitVec 2)
 (ite (not executed) #b00
 (ite (not (and identity_match completed)) #b01
 (ite (and exit_nonzero expected_diagnostic (not unrelated_diagnostic) artifact_absent) #b11 #b10))))
; No execution cannot establish PASS.
(push)
(assert (not executed))
(assert (= verdict #b11))
(check-sat)
(pop)
; Stale or missing source identity cannot establish PASS.
(push)
(assert (not identity_match))
(assert (= verdict #b11))
(check-sat)
(pop)
; An incomplete job cannot establish PASS.
(push)
(assert (not completed))
(assert (= verdict #b11))
(check-sat)
(pop)
; A successful exit is not a negative semantic test pass.
(push)
(assert (not exit_nonzero))
(assert (= verdict #b11))
(check-sat)
(pop)
; Rejecting for an unrelated reason cannot establish PASS.
(push)
(assert (not expected_diagnostic))
(assert (= verdict #b11))
(check-sat)
(pop)
; Mixed expected/unrelated diagnostic output cannot establish PASS.
(push)
(assert unrelated_diagnostic)
(assert (= verdict #b11))
(check-sat)
(pop)
; A rejected input must not publish a guest artifact.
(push)
(assert (not artifact_absent))
(assert (= verdict #b11))
(check-sat)
(pop)
; Non-vacuity: an exact complete correct rejection can pass.
(push)
(assert (and executed identity_match completed exit_nonzero expected_diagnostic (not unrelated_diagnostic) artifact_absent))
(assert (= verdict #b11))
(check-sat)
(pop)
; Mutant control: nonzero exit alone would accept wrong reason.
(push)
(assert (and executed identity_match completed exit_nonzero (not expected_diagnostic) unrelated_diagnostic artifact_absent))
(assert (= verdict #b10))
(check-sat)
(pop)
; Mutant control: accepting diagnostic text alone would allow artifact publication.
(push)
(assert (and executed identity_match completed exit_nonzero expected_diagnostic (not unrelated_diagnostic) (not artifact_absent)))
(assert (= verdict #b10))
(check-sat)
(pop)
; Zero-step failure and an actual wrong-reason failure have distinct verdicts.
(push)
(assert (not executed))
(assert (= verdict #b00))
(check-sat)
(pop)

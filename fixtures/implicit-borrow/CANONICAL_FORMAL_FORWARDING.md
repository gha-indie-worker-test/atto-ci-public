# Canonical explicit formal forwarding: shared cases

These five cases (IB_P_13–15, IB_F_19–20) isolate the user-selected explicit
`borrow! Data data` spelling, implicit reborrowing of an already-borrowed
formal, explicit/implicit equivalence, overlapping shared alias admission,
shared-to-exclusive escalation denial and argument-order conflict denial.
An owner at the outermost call uses an explicit loan, so these fixtures do
not demand the wider borrow-default migration profile.

The generic registry remains TARGET_NOT_EXECUTED for every backend because
these are only five cases of the larger contract. LLVM's current reason
strings are checked by `bash tests/canonical-formal-forwarding.sh COMPILER CLANG`;
portable E_BORROW spelling is still a separate gate. No host-only proof or
source parser rejection certifies full guest ownership semantics. Compile
and execute the same files on all eleven source backends; record exact
compiler revision, target, real output and no-artifact negatives per case.
See https://github.com/atto-lang/atto-spec/pull/487 and merged LLVM #1370/#1373.

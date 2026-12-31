# Checked direct-call inventory v1: independent reference

This verifier checks bounded canonical receipts against an independently reviewed
source/profile-specific expected inventory. The expected fixture is a trust input.
A receipt alone cannot demonstrate that the compiler omitted no call sites.
Expression-tree preorder and CFG instruction order are deliberately separate
scopes; counts and distinct edges can agree even when ordinal assignments differ.
Neither scope claims actor DATA, dynamic dispatch, runtime multiplicity, or signed
provenance. The SMT model proves only abstract integer count conservation under an
admitted fresh/repeated edge transition. The SAT controls show both cases are
reachable and expose two defective accounting rules.

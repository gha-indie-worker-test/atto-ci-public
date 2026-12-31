# Conditional-return affine ownership protocol v1

The model describes an abstract single gate after operand evaluation. A live,
successfully evaluated operand has exactly one unit of ownership. Approval
transfers that unit into a typed return slot; rejection consumes it via cleanup.
No unit is created on an evaluation fault. No exit or continuation is admitted
on that fault.

This is a candidate contract for affine conditional-return lowering, not a
claim of implemented compiler support. The model abstracts the carrier and
its payload into one linear unit; it assumes an independently typed approval
decision and atomic transfer/destruction. It does not prove destructor effects,
exceptions during cleanup, borrow lifetimes, payload layout, alias tracking,
evaluation-fault cleanup of partially initialized objects, or runtime/compiler
refinement. The latter remain separate obligations.

Run `python3 formal/check-conditional-return-affine-cleanup-v1.py` with Z3.
Eight invariant counterexample queries must be UNSAT. Three SAT witnesses
show reachable states where a weakened policy would double-consume, omit
cleanup, or create a return slot despite an evaluation fault.

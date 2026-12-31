# Ordered borrow-register forwarding reference

Enumerate every argument source-index mapping for arities one through six,
including permutations and duplicates; compare ordinary argument assignment
to preserving all incoming registers unchanged. Distinct valid aligned offsets
produce a counterexample for every nonidentity mapping. Enumerate all two-object
alias assignments to demonstrate why equality for one observed call is not
proof that argument order can be discarded. An identity map preserves all
argument values by construction for arbitrary values, conditional on physical
location identity, live authority, ABI/domain match, no clobber and a frame
with no pending cleanup. The model does not prove these premises from compiler
IR, alias exclusivity, machine code or the performance of the optimization.

Companion: https://github.com/atto-lang/atto-source.llvm/pull/1377.
Run `node formal/OrderedBorrowRegisterForwarding.mjs`.

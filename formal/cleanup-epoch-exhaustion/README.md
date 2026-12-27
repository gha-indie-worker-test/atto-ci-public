# Finite cleanup generation exhaustion

Companion to #1844. Model the implementation boundary where the monotonic epoch has a finite representation: nonzero epochs, strictly increasing while drained, denial without mutation at exhaustion or while work remains. A domain must not recycle an epoch after exhaustion. A new independent identity domain would require separate lifetime/isolation proof.

The SMT model uses eight-bit epochs and proves six safety obligations, with two satisfiable counterexamples to wrapping or omitting the drained gate. The C reference exhaustively enumerates 512 reduced-width transitions and 32,385 comparisons with previous epochs, plus four explicit 64-bit boundary cases. Clang UBSan O0 and O2 both passed locally. Assumes serialized access and truthful drain status. No compiler/runtime integration, atomic implementation, or crash recovery guarantee.

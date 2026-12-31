# Bitwise reproducibility and adversarial kernel verification

DESIGN TARGET / NOT_EXECUTED. Keyword spellings are provisional, not adopted grammar. Preserve full AOT, zero guest GC, actor isolation, ownership, stackless continuations and explicit effects.

Extend spec #1018/#1019; contextual candidates reference, variant, equivalent; reuse existing contract grammar where possible (requires/ensures candidates only). Define bitwise profile including signed zero and NaN payload policy, rounding, FMA, reduction order, RNG and target scope. Separate mathematical, ULP, tolerance and observational equivalence; no implicit relaxation. Bind proof to artifact and assumptions; test races, barriers and bounds independently.

## Acceptance obligations
- identical bits positive
- signed zero mismatch
- NaN payload mismatch under strict profile
- FMA contraction changes bits
- reduction reorder changes bits
- out-of-bounds kernel
- divergent barrier
- stale proof artifact

Extend #1018/#1019; reconcile existing heterogeneous execution and reclamation work before readiness.

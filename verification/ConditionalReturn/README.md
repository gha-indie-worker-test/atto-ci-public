# Abstract conditional return Option gate

Run `z3 -smt2 verification/ConditionalReturn/option-gate.smt2`. Require the six named invariant results to be unsat and the three named mutation witnesses to be sat, in order. Local Z3 library execution observed exactly that transcript on 2026-12-01. Model SHA-256: 477d313142fe71306224f2a455ecfc1fb7ecb58896a493e60c164ac623f46924; Git blob: b315ca78c923f820e0f5a569988c8fe648083e55.

The model starts after an abstract single evaluation. It checks tag-gated projection, fault exclusion, preservation of accepted bits, fallback, and zero-sentinel mutations. Arbitrary inactive bits are permitted in the abstract model; this is not a claim about the concrete ABI. It does not prove evaluation count, ownership, actual source admission, CFG dominance, generated CIL, allocation behavior, or compiler refinement. Actual NativeAOT fixture runs remain mandatory.

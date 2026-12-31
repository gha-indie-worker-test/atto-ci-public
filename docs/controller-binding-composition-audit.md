# Constructor / binding admission audit: cross-backend next slice

Status: HOST_MODEL_EXECUTED; COMPILER_GUEST_NOT_EXECUTED. The second finite model checks orthogonal binding/referent permission, replacement of an object, active loan exclusion and move/drop disposition. It explores 33 states and 363 transitions in a bounded two-object, two-reader abstraction; four injected permission/provenance faults were detected in the JavaScript reference execution. This is neither an SMT proof of an unbounded system nor evidence of real cleanup or allocation.

For all of java, llvm, rs, net, wasm, forge, cranelift and js, require individually:

1. Baseline prefix-new nominal enum constructor plus explicit loans, with semantic rejection cases (Rust candidate PR #918).
2. Four permission modes in actual typed IR; legacy profiles must be identified explicitly, not silently changed.
3. Constructor aliases normalized to the same nominal overload, arguments evaluated once, no premature publication.
4. Checked exclusive receiver ABI and borrow-by-default argument lowering.
5. Guest execution with exact source and compiler heads; negative diagnostics must be semantic, no artifact.
6. Native/AOT lanes require actual allocation provenance and destructor evidence, not inferred from a guest return value. JS/browser execution is not native zero-GC evidence.

Current Rust main includes an older negative fixture for val mut and deliberately unsupported mutable out-of-line receiver ABI. No parser-only relaxation or blanket backend promotion is authorized by this audit. Keep all eight combined cells NOT_EXECUTED until independent compiler evidence exists.

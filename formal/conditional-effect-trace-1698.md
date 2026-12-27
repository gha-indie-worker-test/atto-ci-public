# Six-form conditional effect-trace reference

Contract: [Atto spec #290](https://github.com/atto-lang/atto-spec/pull/290).
Distinct from the conditional-return selector proofs in #851 and #852: this reference concerns conditional expression versus imperative control flow.

Reference blob: `43bb398b6fa05292d9f3362c4771a716877e3a88` (Git SHA-1), identical to Java #2700. Run `node formal/conditional-effect-trace-1698.mjs`. The finite abstract model is not a source compiler, and its abstract fault/cleanup tokens do not prescribe an exception ABI.

| Form | normal selected result | missing else |
| --- | --- | --- |
| value if | local join | reject |
| ternary | local join | reject |
| braced ternary | local join | reject |
| prefix do-if | callable return | allowed |
| suffix if-do | callable return | allowed |
| braced statement if | callable return | allowed |

Every case must type-check both arms, evaluate a strict boolean predicate once, and evaluate only the selected arm. In the model, the normal arm produces 7, and its two abstract cleanup actions run in reverse acquisition order. The missing imperative else falls through. A divergent arm propagates instead of joining. Abstract tokens are not yet real guest traces.

## Backend implementation evidence

All entries below are **NOT_EXECUTED for this new trace contract**, not a statement that existing conditional features are unsupported.

| Backend | compiler/JVM/native guest | actual cleanup trace |
| --- | --- | --- |
| Java | NOT_EXECUTED | NOT_EXECUTED |
| LLVM | NOT_EXECUTED | NOT_EXECUTED |
| Rust | NOT_EXECUTED | NOT_EXECUTED |
| Wasm | NOT_EXECUTED | NOT_EXECUTED |
| .NET | NOT_EXECUTED | NOT_EXECUTED |
| Forge | NOT_EXECUTED | NOT_EXECUTED |
| Cranelift | NOT_EXECUTED | NOT_EXECUTED |
| JS | NOT_EXECUTED | NOT_EXECUTED |
| HDL | NOT_EXECUTED | NOT_EXECUTED |

Backend maintainers must supply real compiled-source positive and negative cases, exact compiler and fixture identities, selected-arm and predicate receipts, return-scope checks, and explicit cleanup observations where supported. Fail closed on unsupported target profiles; do not substitute a host model or interpreter for a claimed native guest. The model's 288 abstract cases and six mutation controls are reference evidence only.

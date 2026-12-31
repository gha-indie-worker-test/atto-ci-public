# Scoped enum-case loan reference parity

Companion to nominal ADT ownership contract #493 and [Java #2683](https://github.com/atto-lang/atto-source.java/pull/2683). This is a proposed bounded reference, not language spec approval or compiler certification.

Run `node formal/enum-case-loan-bounded-reference.mjs`. Model Git blob: `bbc08db6f33bfc60e892669160c910f44e43771f`. [Java reference runner](https://github.com/voxletra/atto-ci/actions/runs/47178355689/job/144510359969) produced 20 states, 360 transitions, 52 accepted, 308 rejected and all six mutation controls detected. This receipt qualifies the reference bytes only.

| Obligation | Positive / negative guest target |
|---|---|
| Exact nominal root | Read live immutable case loan; reject a foreign root |
| Scope lifetime | Read within arm; reject use after exit or stale generation |
| Source ownership | Move unborrowed source; reject moving loan root while borrowed |
| Immutable view | Read non-Copy field; reject taking it |
| Escape | Reject returning or storing loan beyond arm |
| Suspension | Reject suspend/cooperate while the case loan remains live |

Require actual source compiler admission, specific negative diagnostics (unsupported syntax is not a pass), execution of positive guest cases, and exact compiler/fixture identity before any backend is certified. Java, LLVM, Rust, Wasm, .NET, Forge, Cranelift, JS, HDL, Atto and realtime: all UNVERIFIED for this model-to-implementation obligation. An interpreter or model pass is not native execution evidence. Two roots, two epochs, one active immutable loan; no nested loans, actor turn or cross-thread proof. Relevant existing work: [spec #178](https://github.com/atto-lang/atto-spec/pull/178), [LLVM #791](https://github.com/atto-lang/atto-source.llvm/pull/791), [Rust #918](https://github.com/atto-lang/atto-source.rs/pull/918). Do not infer feature support from these links.

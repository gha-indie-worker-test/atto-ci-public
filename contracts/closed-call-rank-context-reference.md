# Closed-call rank: contextual memoization reference

Extension of [closed-call rank v1](closed-call-rank-v1.md), for its opt-in closed nonrecursive scalar profile only. Context keys may refine range information but cannot alter the syntactic typed call inventory. Each call must analyze both its full-domain and narrower summary. Detect recursion by active signature, not by contextual key; cached height must fit the active prefix. This reference does not admit dynamic calls, tail transfer, or bounded recursion, and does not prove compiler extraction or runtime stack bytes.

The independent path oracle enumerates all 512 directed three-signature graphs including self edges, eight context mappings, twelve declaration/context visitation orders, and three limits. The cache implementation has two contexts per signature. The deliberately defective algorithm omits only the cached-prefix check.

Expected exact transcript: `{"cases":147456,"accepted":3744,"rejected":143712,"mutantMismatch":1102,"contextChangingRecursionRejected":true}`.

Run `node tests/closed-call-rank-context-reference.mjs`. The same model function was executed in V8 before publication. Backend adapters must separately demonstrate exact compiler source/IR extraction and guest acceptance/rejection; Java, LLVM, Rust, Forge, .NET, Wasm, Cranelift, JS and HDL adapters are not executed by this reference. See Java integration #2823 for a concrete checked-i32 implementation candidate.

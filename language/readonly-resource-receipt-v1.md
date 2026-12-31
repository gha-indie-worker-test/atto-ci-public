# Closed readonly resource receipt v1 (candidate)

Scope: the bounded readonly native source profiles in LLVM, Forge and Cranelift. This is an informational compiler report, not an authorization credential or a release-wide resource certificate.

After successful complete lowering a backend may report a single line, with its output format's comment prefix:

```text
ATTO_READONLY_RESOURCE_V1 root_objects=1 root_payload_bytes=16 guest_call_depth=3 heap_ops=0
```

- `root_objects`: number of admitted root-owned stack-object constructions represented in the unoptimized lowering.
- `root_payload_bytes`: sum of initialized object field payloads in that lowering. In the current i64-only profile each field contributes exactly eight bytes. No ABI, padding, spill or saved-register bytes are included.
- `guest_call_depth`: longest reachable synchronous source guest call chain including the root. Evaluate call arguments before entering the callee; compose non-overlapping subcalls by maximum. Do not count backend arithmetic helpers or ABI frames. Tail-call lowering may reduce physical frame depth.
- `heap_ops`: number of heap allocation operations directly represented by the closed admitted guest lowering. Zero is not a claim about compiler-host allocations, runtime startup, shared libraries, allocator internals, or optimized machine code.

The v1 report is not sufficient by itself to authorize execution, establish allocation freedom for an arbitrary artifact, or establish physical stack quota admission. A failed compilation must not publish a successful report. Backend-specific profile limits remain explicit and must not be interpreted as language-wide limits.

For independent qualification, bind the exact source commit/tree, compiler identity, target, admitted profile and emitted artifact digest to the execution receipt. Compare all common fields on identical fixtures; compare runtime allocation observations separately. Production certificates require a verified typed-IR witness, independently validated lowering/refinement, and target-specific machine resource evidence. Unknown or unavailable evidence must not silently become zero.

The accompanying `formal/readonly-resource-algebra-v1.smt2` verifies the abstract synchronous rank composition and a bounded payload accumulation invariant; it does not establish implementation refinement.

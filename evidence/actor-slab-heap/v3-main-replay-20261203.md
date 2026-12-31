# Slab v3 implementation correspondence — 2026-12-03

Independent executed replay of actual allocator code on immutable public main snapshots. This supplements rather than replaces the prior v3 manifest (including its .NET evidence). It is host allocator evidence, not guest, concurrency, cross-heap identity, raw/raw ABA, full physical metadata accounting or zero-GC certification.

Common fixture: 2,672 unsigned words, blob b0a2bf8f00f0117550fc50084da4e0f4b58d5af5, SHA-256 cc245e3fa9c0342fdae5413f7c930ae8bcbd44454128ab5ee72b7ae2a2259dc2.

| Backend | Exact source head | Exact tree | Executed receipt |
| --- | --- | --- | --- |
| Rust | ad5fd937f8fa8c594173fa26cdf1a39321b31a11 | ec37e9752a2b6f20169822c90a61594cf2c937bf | [job 144584495551](https://github.com/gha-indie-worker-test/atto-ci/actions/runs/47198850099/job/144584495551): 13 tests passed, none failed/ignored; v3 golden test passed; overflow checks enabled |
| Java | 6b9301e63ab851f6cedbcda2a61b83685342197e | e969111b080cd8d03ca11b06c60c19aaaa7e61f5 | [job 144584496219](https://github.com/gha-indie-worker-test/atto-ci/actions/runs/47198850099/job/144584496219): 15 release ownership scenarios; v1 and v3 zero differences; javac --release 17 -Xlint:all -Werror |
| LLVM | 0427cd3a8232062191e4596144aaa851b0ec6386 | 74b11b17a66d6cbb01eb90233e27aa1355575ea4 | [job 144584496511](https://github.com/gha-indie-worker-test/atto-ci/actions/runs/47198850099/job/144584496511): GCC and Clang actual allocator ASan/UBSan; 12,285 generation cases per toolchain; independently generated v3 transcript matched for both |

All three jobs executed five successful steps each. Full exact source head/tree and shared fixture were checked, and tracked source integrity was verified after execution. [Temporary carrier](https://github.com/gha-indie-worker-test/atto-ci/pull/78) used anonymous public fetch, no credentials or private export.

## Independent formal replay

Local libz3 4.13.3.0 evaluated the exact existing formal/handle32-release-authority.smt2 blob 71ed5ad459aac4393de99658b3a2ecd51f06ef6f: eight UNSAT obligations and six SAT feasibility/mutation controls matched. The model is a serialized single-slot abstraction, not proof that the implementation authenticates domains or pins, or that physical allocation/reclamation is concurrent-linearizable. Do not infer a full 32-bit generation field in actual Handle32 layouts.

Next gates: actual backend-specific generation-width and quarantine correspondence, metadata charge accounting, verified owner/lifetime guest lowering, physical pin and retirement correspondence, Wasm/Forge/Cranelift/JS actual heap execution, and zero-GC instrumentation.

## Fourth-backend current snapshot supplement

.NET source 50de016b81d6e8a01866dddc9d9b41f6f7ab5e08 / tree a9cc5163548d7ba79601600c5a45a1a00296ab38 passed actual CoreCLR and Linux x64 NativeAOT host allocator probes: [job 144588967079](https://github.com/gha-indie-worker-test/atto-ci/actions/runs/47200076656/job/144588967079). Each mode passed 15 mixed release scenarios, 6,144 steady-state handle operations and 1,024 large allocation operations, zero current-thread managed allocation bytes within the measured loop, and the same 2,672-word v3 transcript. The initial out-of-tree publish failed fixture discovery; the corrected in-tree publish passed. No guest or whole-runtime zero-GC claim. The same run also executed the bounded .NET liveness model (624 states, 925 edges, 9,360 resolution checks). Independent hosted Z3 4.8.12 replay of the release authority model passed eight UNSAT and six SAT: [job 144588966913](https://github.com/gha-indie-worker-test/atto-ci/actions/runs/47200076656/job/144588966913).

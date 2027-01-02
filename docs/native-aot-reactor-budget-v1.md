# .NET Native AOT reactor handoff experiment (draft)

Complement [.NET physical turn #130](https://github.com/atto-lang/atto-source.net/pull/130), [pin retirement #585](https://github.com/atto-lang/atto-source.net/pull/585), and legacy [locality #323](https://github.com/ores-truffle-oreslang/oreslang-source.net/pull/323). Preserve strict full guest AOT targets on Windows/Linux; do not fall back to runtime IL generation.

Compare existing asynchronous socket completion dispatch against a bounded actor-affine handoff. Reused completion/pool entries carry generation and owner; cancellation notification is not proof of OS quiescence. No synchronous wait on a reactor and no uncontrolled continuation inline on completion thread. Bound queued count and retained bytes, independently of managed-host allocations.

Acceptance: actual NativeAOT emitted executable runs a mixed socket/CPU guest; force pool exhaustion, duplicate/late completion, actor close and shutdown; check ownership and one notification. Negative unknown blocking FFI fails before artifact where the profile forbids it. Report Windows and Linux separately, process RSS, allocations/request, host GC and guest GC separately, p99 and throughput at same load. Keep existing runtime canonical and integrate results into #585; no implementation or measurements claimed.

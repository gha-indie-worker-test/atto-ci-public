# Frozen CIL session provider reuse

The existing process-local FrozenCilSession now shares private parser-produced
provider results between successful CIL misses. An identical consumer and
package lock inventory still returns a defensive copy of the exact CIL hit.
A consumer edit reuses unchanged providers; a provider edit follows the
existing conservative frozen graph invalidation contract. All misses lower
and verify the complete current CFG and emit CIL. Forced cold bypasses provider
reuse. Provider state publishes only after successful bounded CIL emission.

The persistent frozen CIL store and authority are unchanged. This is not a
native executable cache, general per-function checked CFG persistence, or
proof of zero GC. NativeAOT qualification compiles produced CIL to native code
and executes it; native linking is not reused.

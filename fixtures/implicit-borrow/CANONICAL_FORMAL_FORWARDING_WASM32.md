# Canonical formal forwarding: LLVM-derived wasm32

The five existing shared fixtures are run without source rewriting through the
pinned production LLVM compiler's wasm32 lowering, Clang 19 and Node WebAssembly.
All positive guests must be import-free, use fixed 128 KiB linear memory, expose
only main and memory, and return the full i64 result 42 at O0 and O2.
Both negatives must fail in the checker with no IR; the portable diagnostic
prefix remains unqualified. This is not an independent atto-runtime.wasm
frontend or hardware register-movement guarantee. No backend registry
promotion follows from this bounded target lane.

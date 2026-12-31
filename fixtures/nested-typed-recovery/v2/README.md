# Nested typed recovery v2 — closed NativeAOT and Wasm qualification

The ten standalone sources use the exact v1 inner and outer handler expressions with a closed main calling the four-parameter outer helper. No per-backend translation is required. Cases include inner recovery, outer addition and division overflow, both handlers, two divide-by-zero propagation paths, precedence over a zero divisor, and consumption of an inner recovery as a normal value. The expected.tsv values were independently checked with Python arbitrary precision and JS BigInt; the compiler runs remain unqualified until exact execution receipts.

check_wasm.mjs independently checks the unchanged v1 dynamic source across 13^4 tuples and three output sentinels, including zero imports and unchanged linear-memory size. Those observations do not prove general zero-GC or no allocations. Scope: call-boundary nesting only; no general lexical handlers or cleanup.

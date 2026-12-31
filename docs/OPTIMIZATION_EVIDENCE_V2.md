# Cross-backend optimization evidence v2

**Status: structural candidate, not a benchmark result or authenticated execution receipt.** This is a versioned extension; v1 remains unchanged for existing consumers.

## Backend coverage

The software backend set is now Java, LLVM, .NET, Wasm, Forge and Cranelift. All six use the same workload identity, expected output digest, warm-up policy, sample count, environment fields and measurement units.

## Measurement contract

Each measured workload records:
- Compile time and first execution time (nanoseconds).
- Repeated steady-state latency (nanoseconds), throughput (operations/second), and allocations (bytes/operation).
- Code size and peak resident memory.
- Exact compiler commit and binary digest, source fixture and workload digests, target triple, optimization profile and machine environment.
- Correctness output digest plus executed negative controls.
- Exact workflow run, attempt, job, nonzero executed steps and successful conclusion.

A `MEASURED` record requires at least five samples, at least one warm-up, a matching output digest, all declared negative controls passing, and complete measurement arrays. Do not compare results across records unless workload/fixture hashes, target, profile and environment are comparable.

## Evidence levels

- `NOT_MEASURED`: no performance samples; never a zero-latency result.
- `SIMULATED_ONLY`: model/simulation output; not a native execution measurement.
- `FAILED`: correctness or measurement failure; never a performance win.
- `MEASURED`: structurally consistent measured run. Still **not authenticated** by this validator.

The validator returns `authenticated:false` and `performanceClaimCertified:false`. A trusted consumer must authenticate GitHub records, download/rehash the artifact, validate runner identity, and confirm the exact compiler/workload/environment tuple independently.

## Integration targets

- Cranelift roadmap: [#765](https://github.com/atto-lang/atto-source.cranelift/pull/765)
- Forge roadmap: [#951](https://github.com/atto-lang/atto-source.forge/pull/951)
- LLVM roadmap: [#1871](https://github.com/atto-lang/atto-source.llvm/pull/1871)

These existing backend roadmaps remain canonical for backend-specific optimization strategy. This PR supplies only their shared evidence envelope; it does not duplicate or replace backend optimization plans.

## Tests

Run `node --test tests/optimization-evidence-v2.test.mjs`. The suite covers all six backends, insufficient samples, changed workload output, incomplete arrays, zero-step jobs, failed negatives and non-measured statuses.

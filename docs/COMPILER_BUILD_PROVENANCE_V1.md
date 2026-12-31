# Compiler build-provenance receipt v1

**Status: structural contract candidate.** This validator checks internal consistency only. It does not authenticate GitHub, Actions, the runner, signed attestations, toolchain contents, or artifact bytes. A structurally valid receipt is not a trusted build or release approval.

## Purpose

Bind one canonical source tree to a token-free alternate-runner mirror and to a completed compiler/test execution. This lets the conformance layer prove that the carrier built the same source tree without giving its workflow a cross-organization token for the private source repository.

## Required invariants

- Origin and mirror have the same Git tree SHA and the same SHA-256 blob-manifest digest.
- The mirror explicitly declares `BYTE_IDENTICAL`; this is still a claim until a trusted verifier hashes every path/blob from both sides.
- Builder workflow repository and head SHA must equal the mirror repository and mirror commit.
- The build must be completed and successful, with a positive executed-step count; queued, skipped and zero-step runs are invalid.
- Compiler identity includes backend, source commit, binary SHA-256, toolchain SHA-256, lockfile SHA-256, target triple and profile.
- Artifact SHA-256 and size are bound to the output.
- Test accounting must be complete: executed = passed + failed, with zero failures.

Supported backends: Java, Rust, LLVM, .NET, Cranelift, Wasm, JavaScript, Forge and Wasmtime. Canonical repository identity is required for each. This list denotes receipt support, not executable compiler qualification.

## Trust boundary

The receipt's strings, hashes and status fields are untrusted until a separate verifier obtains authenticated GitHub run/job records, downloads artifacts by immutable run/job identity, recomputes source-tree and blob-manifest digests, and verifies compiler/artifact bytes. Never accept a PR-controlled JSON receipt as proof of its own authenticity. The validator returns `authenticated:false` and `releaseTrusted:false` by design.

## Alternate-runner procedure

1. Resolve the source repository's exact commit, tree, path list and blob SHA values.
2. Only when the source-export policy explicitly permits the exact destination and source scope, mirror the Git tree without credentials. Incident holds and deny-by-default rules take precedence; otherwise use source-local execution. A structural receipt never authorizes transfer.
3. Recompute every blob SHA and the complete tree SHA on the carrier.
4. Require exact equality of tree SHA and canonical blob-manifest SHA before scheduling the build.
5. Run the carrier workflow against its local mirror commit using its own Actions identity and budget.
6. Collect exact run/job IDs, executed step count, compiler/toolchain hashes, artifact hash and test receipt.
7. Authenticate those facts out-of-band before upgrading evidence status.

## Non-goals

This is not a SLSA attestation, does not establish hermeticity/reproducibility, and does not prove the compiler is correct. It does not grant permission to export private source. It does not claim any backend currently passed a guest run.

## Tests

Run `node --test tests/compiler-build-provenance-v1.test.mjs`. Tests exercise structural consistency and fail-closed negative cases only; they do not contact GitHub or authenticate a runner.

# AttoLang Rust/Wasm browser compiler provenance

This is a human-readable **candidate integration** receipt for `atto-lang/atto-lang.github.io`, not a compiler release approval or a claim that a Draft PR has been merged/deployed. The authoritative machine-readable artifact receipt is [`play/public/atto_compiler.receipt.json`](public/atto_compiler.receipt.json); CI must validate the actual binary bytes.

## Pinned browser compiler artifact

- Source repository: `atto-lang/atto-source.rs`
- Source commit: `6e51d82e08a62210743ce118b02dcc2890708c86`
- Exact source tree: `c41f5d2ab933baecb4f15c0fb43335cde02287a0`
- Toolchain: `rustc 1.85.1 (4eb161250 2025-03-15)`
- Target: `wasm32-unknown-unknown`
- Compiler ABI: `2`; guest ABI: `atto.browser.guest.v2`; project ABI: `1`
- Binary: `play/public/atto_compiler.wasm`
- Binary size: `3968165` bytes
- Binary SHA-256: `00f02aabdee1e37f374992e48b8eca794e9ff21c99c62c23ba8ee83133727656`

The browser verifies the published compiler bytes against `play/src/compiler-pin.js` and the structured receipt. A mismatch must fail closed, not fall back to a JavaScript language evaluator or a canned output.

At runtime, **one disposable tenant Web Worker** hosts the tenant's actor execution boundary. Actor instances receive separate private `WebAssembly.Instance` objects, not a dedicated Web Worker per actor. These restrictions are part of the pinned guest-v2 host profile; they are not proof of hostile-tenant isolation across all native backends.

APPROVAL_LINE Build it from the source commit with:

```sh
CARGO_PROFILE_RELEASE_OPT_LEVEL=z cargo +1.85.1 rustc --locked --offline --release --lib --target wasm32-unknown-unknown -- -C link-arg=--max-memory=67108864
```

The size setting matters: the default `opt-level=s` gives about 4.56 MB, over the 4 MiB release budget. Output and diagnostics were identical between the two settings for 1,931 `.atto` files. Two clean builds on macOS and one on Linux gave the same bytes. The [qualification run](https://github.com/gha-indie-worker-test/atto-ci-public/actions/runs/53059924188) built it on Linux and ran the Play catalog in Chromium.

What changed for Play users:

- `int / int` gives a fraction: `7 / 2` is `3.5`. Use `Integer.div_trunc(a, b)` for whole-number division.
- A plain class parameter only reads its argument. To take the object over, declare the parameter `rebind` or `mut` and call it with `take!`.
- A method called on a loan may return a new object, and `copy!!` can copy through a shared loan.
- Every actor, including a `serial actor`, reads and writes its state in `self.handle_state(...)`.
- Arrays of structs can choose their memory layout: `layout=aos`, `soa` or `aosoa(n)`. Three design patterns show it.
- `xor` and `^^` both work on booleans.

## Previous project ABI v1 release qualification

Publication authorization and exact digest are recorded in [release issue #290](https://github.com/atto-lang/atto-lang.github.io/issues/290). The source is public; no private compiler candidate is approved for disclosure. The candidate was built with Rust 1.85.1 for wasm32-unknown-unknown using `cargo +1.85.1 rustc --locked --offline --release --lib --target wasm32-unknown-unknown -- -C link-arg=--max-memory=67108864`.

The [isolated release qualification run 47167226552](https://github.com/voxletra/atto-ci/actions/runs/47167226552) passed 696 Node tests, 233 release checks, 77 source and 72 staged Chromium scenarios. The separate project gate exercised five files, dependency changes, private and missing imports, and recovery. Artifact 15754479975 ZIP SHA-256: `e2c67f587af04e4120940b865010a1f36240fe01aa9dd1a7862b21b489edda46`. The vendored Wasm Git blob is `56c822cf4798b27947bb0c6b7b39b55763727b07`. ZIP and binary hashes were independently verified before transfer.

The project capability is additive; single-file compilation retains compiler ABI 2. The browser project accepts bounded logical file maps, direct relative function imports, file-root namespaces, aliases and visibility checks. No transitive import, arbitrary filesystem access, or native-backend parity is claimed. The exact proposed release tree must pass production-equivalent tests; this receipt does not establish deployment.

## Candidate project capabilities

The candidate enables manifest-based package linking, transitive imports, explicit local namespace and function imports, and typed module imports through the package profile. Chromium executed the typed module example and verified rejection and recovery after an incorrect argument type. Cross-file class imports remain unsupported.

[Hosted qualification](https://github.com/atto-lang/atto-lang.github.io/actions/runs/48991568672/job/150687105560) rebuilt this digest from the exact Rust tree, executed eight import cases with 15 denials, preserved all 48 previously executed pattern guests and 20 structured rejections, and passed the Chromium project suite. This execution is release evidence. Publication requires separate approval.

## Compiler-backed examples and testing

The current executable/diagnostics-only memberships and expected stdout/return values are defined by `play/example-backend-profile.json`; derive counts from that file instead of copying a stale number into release notes. `play/tests/pinned-preview-admission.test.mjs` must compile every advertised executable source with the actual pinned Wasm compiler, run the emitted guest Wasm, compare exact output, and verify that other language-preview samples are rejected with positioned diagnostics and **no** executable artifact.

The pull request's `AttoLang PR build, test and security` workflow must complete with real executed Node/Wasm and Chromium tests, staged-asset checks, and verification of the proposed merge commit. A source-only catalog test or an observation-only public-site check does **not** establish deployment or successful guest execution of this candidate.

## Experimental compiler work is not released

The evolving `atto-lang/atto-source.rs#470` list-based SelectPlan implementation is stacked on the unreleased `#262` async runtime. That experimental branch is **not** the pinned browser compiler. Its Rust, wasm32, Node and Chromium tests must pass on the actual current head before any repin. No keyed `from_map`, full cancellation/ownership enforcement, or cross-backend parity is claimed by this website receipt.

**Security:** `play/public/atto_compiler.wasm` is publicly accessible once published through GitHub Pages. Never copy unpublished private source into a cross-org runner without independent source-export authorization, and never substitute a skipped, cancelled or zero-step CI job for successful test execution.

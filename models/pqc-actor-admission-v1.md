# Candidate post-quantum remote actor admission, v1

This is a design proposal and finite reference, not a transport implementation or certification. Coordinate with atto-spec#546 and atto-rpc#10: remote application ingress is receive-only.

* Require an explicitly recognized effective policy. Hybrid requires both classical and PQ key establishment and peer authentication; post_quantum requires PQ key establishment and authentication. No automatic fallback. The final suite definitions and provider availability must be qualified before setting defaults.
* Require an approved provider, authenticated transcript and peer binding, valid scoped capability, exact actor target and current generation, receive-only operation, current policy epoch, fresh request and disabled early data.
* Evidence is verified internally, not accepted as peer assertions. Check authority and freshness at atomic admission; revocation, rotation and generation change must invalidate stale evidence. An unsupported backend fails closed.
* Local in-process calls need not pay remote transport costs; they retain ordinary ownership and authority checks.
* No new cryptographic construction. Use qualified standardized providers; establish interoperability, known-answer tests, key handling, side-channel and entropy evidence separately.

Run `node models/pqc-actor-admission-v1.mjs` for a finite Boolean projection: 49,152 profile/evidence combinations, 5 accepts, 49,147 rejects, 98 malformed evidence checks and 14 omitted-guard mutation controls. This checks a predicate, not the implementation of any evidence producer or a temporal revocation proof. Next require actual backend admission adapters, a transition-system proof covering revocation/replay and concurrency, and provider interoperability tests.

Parity targets: Java/JVM and Native Image, LLVM, Forge, .NET Native AOT, Rust, JS, WASM, Cranelift, Wasmtime; HDL/embedded require explicit supported-profile evidence. Mark each unqualified until actual backend execution; reference replay alone does not establish parity.

## Independent provider qualification (bounded synthetic model)

Run `node models/pqc-provider-qualification-v1.mjs`. The independent positive table checks 6,144 combinations (6 accepted, 6,138 denied), twelve malformed trusted-fact denials, two additional classical-only policy controls, and ten omitted-guard mutations. Target, provider, version, build, negotiated key establishment and independently verified authentication must match the local qualification registry; authenticated receipt and peer identity are separate required facts. Synthetic target/provider identifiers deliberately make no claim of real support. No protocol proof, provider certificate validation, cryptographic vector execution or compiler refinement follows. Align with atto-spec#549; each backend must independently qualify actual providers and run guest tests.

## Expanded host provider smoke

Run `bash models/pqc-openssl-smoke-v1.sh` with OpenSSL 3.5+ supporting all sets and Python 3. Exact script blob `d31438759ec3975d88ff424a9d7f78931c3c5d72`: Bash syntax check and Linux x86_64 OpenSSL default provider 3.5.5 local execution passed all 18 parameter sets / 72 check categories. ML-KEM: roundtrip, wrong-key separation, same-length ciphertext implicit rejection, truncated ciphertext denial. Signatures: valid verification, wrong key, modified message and modified signature. Existing four-set shell smoke extended rather than duplicated. Negative exit checks do not establish precise provider failure classification. Synthetic temporary files are removed, not guaranteed physically erased. No KAT, independent interoperability, FIPS module validation, TLS, side-channel or Atto guest certification.

Each backend owns its provider binding and must report target, compiler/runtime SHA, provider version/build, algorithm and parameter set, known-answer vector origin, actual guest execution and negative receipts. Separate JVM/Native Image, LLVM, Forge, .NET Native AOT, Rust, Cranelift, JS, WASM/browser, HDL, realtime and embedded. The common host smoke is reusable but none is qualified by it. No automatic fallback.

CI: six runs on model head 4e95005c7b1437d3de1b6c0162cda11f40105cab failed with zero jobs. Source-free private carrier probes agent-pontifex/atto-ci run 47603133936 and akrion-sim/atto-ci run 47603141553 each failed with steps=null; no source copied. Hosted tests NOT_EXECUTED.

## Exact suite-pair qualification (supplemental model)

`node models/pqc-suite-pair-qualification-v1.mjs` tests 1,296 synthetic combinations; five allowed, 1,291 denied, seven omitted-guard mutations detected. The independent-list mutation admits two unqualified cross-pairs. A qualified provider's separate algorithm lists are not proof of qualification of a particular protocol tuple. This model assumes trusted receipt and connection binding as abstract verified facts; it omits explicit target and protocol identifiers, which remain separate required evidence in atto-spec#549. No provider, guest, protocol or runtime proof. Exact source blob `02695170097d91ae8b97c218bf505767ceeb6a88` readback matched the locally executed model.

## Independent native host and SMT rerun

Exact C smoke blob `7b285fd46dea81ac212655d5a6bb3bd41749453e` verified with `git hash-object`; GCC 14.2 and Clang 17, each O1/O2 with `-Wall -Wextra -Werror -fsanitize=address,undefined -fno-omit-frame-pointer -no-pie`, leak detection and UBSan halt-on-error. All four builds and executions passed ML-KEM-768/1024 and ML-DSA-65/87 (10 negative controls per run), OpenSSL runtime 3.5.5, Linux x86_64. Sanitizers instrument the test harness, not the entire prebuilt provider. This is reusable native host evidence for LLVM/Forge/Rust/Cranelift binding work, not Atto guest or cross-provider qualification. Exact SMT blob `fd708f8341e87cf2d02d0339b03661f84dbd5e56` verified with `git hash-object` and replayed through local libz3 4.13.3.0: eight UNSAT then five SAT as expected. Assumptions remain fixed-ticket atomic admission; not production refinement.

On head `d1e25377533a5af83cfed31f2bc1098cdbe179f8`, all twelve returned source Actions runs failed with empty jobs. Source-free carrier probes zed-pkg-test/atto-ci run 47603837506 and honeypot-r-us-test/atto-ci run 47603846446 failed with steps=null. No usable runner or billing cause established; no source transferred. Hosted tests NOT_EXECUTED.

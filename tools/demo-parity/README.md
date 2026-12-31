# Spin server matrix

Run on a POSIX host with Git, Node 22+, Python 3, Bash, GNU timeout and curl and loopback networking with port 8080 free. Use a clean Spin checkout with its committed router and telemetry submodules initialized. The runner records the actual checkout revision. The runner records the exact candidate revision and tree. Run only trusted, reviewed launchers. Keep config and output outside all checkouts.

```sh
node --test tools/demo-parity/spin-matrix.test.mjs
node tools/demo-parity/spin-matrix.mjs /absolute/atto-spin /absolute/config.json > /tmp/spin-results.json
```

Example partial config for a Java checkout built at the checkout commit with Maven classes and target/classpath.txt, and Oracle GraalVM matching the pinned Truffle version (set `SPIN_JAVA_BIN` to that Java executable), and a diagnostic LLVM C++ build.

```json
{
  "java": {
    "root": "/absolute/atto-source.java",
    "probe": "/absolute/atto-spin/scripts/adapters/java-candidate.sh",
    "adapter": "/absolute/atto-spin/scripts/adapters/java-candidate.sh"
  },
  "llvm": {
    "root": "/absolute/atto-source.llvm",
    "probe": "/absolute/atto-source.llvm/build/oreslang-llvmc"
  }
}
```

Use net and cranelift for the other keys. Their probes must accept check-modules and check respectively. An execution adapter must accept the server CLI used by Spin scripts/check-portable-server.sh. Never substitute another backend. A missing backend is NOT_EXECUTED. Compiler success alone is PARTIAL. Failures retain stdout and stderr, so review reports for private paths before sharing.

Exit zero requires all four PASSED_SUITE outcomes. Each requires a successful full inventory, the exact program and module counts of the Spin checkout, and the real server suite, including concurrent traffic, drain, bounded rendering, exact escaped pages and the six actor profiles. The serial and concurrent one-worker routes must report peaks of one and at least two respectively, and the pooled example must exercise four reusable workers. The runner records checkout revisions and launcher digests. Review build provenance separately, especially for wrapper scripts. The runner cannot attest AOT code generation, certify an arbitrary launcher, or qualify other applications.

## Independent LLVM and Cranelift HTTP text actor slices

The integrated LLVM candidate `0c32151d6b02348285f5fe5476faf3350babadb4` executes the actual Spin `verification/http_text_actor.atto` using the native HTTP transport on the scheduler's existing carriers. Spin `521de8e0330362d67f305d75124eaa5c46fa49be` executed 200 exact responses at each of one and four carriers, with 200 successful response awaits, 400 guest turns, zero transport errors and no pending I/O watches at shutdown. This is a separate partial result. The full matrix still requires the complete Spin application plus all server tests.

```sh
python3 -B tools/demo-parity/llvm-http-text-slice.py \
  --spin /absolute/atto-spin \
  --llvm /absolute/atto-source.llvm \
  --compiler /absolute/atto-source.llvm/build/oreslang-llvmc \
  --carriers 1 \
  --output /tmp/spin-llvm-http-text-receipt
```

The runner uses clean source checkouts, the supplied LLVM or Cranelift compiler binary and the same pinned native fixture transport. Use `--cranelift /absolute/atto-source.cranelift --compiler /absolute/atto-source.cranelift/target/debug/attoc-cranelift` alongside `--llvm` to produce Cranelift guest object code. In that mode only the C/C++ runtime is compiled from the LLVM checkout; no LLVM guest compiler or guest object is invoked. It compiles the original Spin actor, links its native object and tests 200 actual HTTP requests with 50 concurrent clients. Empty, Unicode/NUL and 8 KiB payloads must echo byte for byte, all response continuations must complete, the requested carrier count and the guest/transport turn accounting must agree, and shutdown must report zero transport errors and no pending socket watches. The receipt captures both source trees and the compiler, guest, imported module, IR, object and executable digests. Use a fresh output directory. A successful receipt records `PARTIAL` and does not satisfy a full Spin matrix cell. Verify compiler build provenance independently.


### Shared native slice performance

The Rust load generator sends the actual compiled text actor a fixed three-byte
POST body over persistent HTTP/1.1 connections. Each successful response must
echo those bytes with the expected Content-Type and framing. Every measured
request contributes a latency sample, with warm-up, measurement and drain
accounted independently. Run each backend sequentially on the same host and
carrier/actor/client configuration.

```sh
rustc --edition=2021 -O tools/demo-parity/http-text-load.rs -o /tmp/http-text-load
# Append these options to the verified native slice command above:
# --benchmark-client /tmp/http-text-load --benchmark-clients 100 \
# --benchmark-actors 100 --benchmark-warmup 10 --benchmark-seconds 30
```

The receipt includes throughput completed inside the timed interval,
p50/p95/p99/p99.9, startup, Peak RSS and OS thread sampling, raw latency CSV
digest, exact compiler/guest/runtime identities and final accounting. This
benchmark exercises the HTTP text actor slice with common transport and does
not include the full Spin application routing, middleware or complete actor
profiles. A comparable full-demo ranking requires the full demo to execute on
every backend with the same admitted workload.


## Complete mixed Spin and stdio CLI performance

`benchmark-spin-mixed.py` measures the real mixed HTTP application. Supply the
compiled guest executable and its grants. The runner adds the carrier setting. Every measured
HTTP response must match its expected route, actor mode and exact body. The
persistent mode also verifies physical socket identity. Use equal carrier and
client counts across backends and rotate repeated sequential runs. A failed
trial records the guest exit/error rather than silently omitting requests.

Every runner takes `--backend` and `--carriers` and passes the count the way
that backend reads it: `--carriers N` for a native CLI guest, the third
positional argument for a native HTTP guest, and `ATTO_ROOT_CARRIERS` for .NET.
Native guests ignore the variable. The runners first check that the guest
rejects a count of zero, and reports record how the count was passed. It is not
a measurement of the carriers a guest started; only the text actor slice above
reads that from guest metrics.

After SIGTERM a guest must exit 0; the .NET process host may also report its
completed shutdown as 143. A guest killed by the signal fails. A timeout kills
everything the command started, including processes in other process groups.
The rules live in `harness.py`, and `test_harness.py` (run by `npm test`)
checks them against fake guests and compilers.

`benchmark-stdio.py` measures a compiled CLI variant on identical repeated
fixture JSONL with a real read-only SQLite database and log, explicit exact file
grants, and byte-verified committed fixture sources. It checks all output
records against the independent golden, verifies clean stdout/stderr and read-only
DB bytes, and reports throughput including process startup and drain. It reports
child RSS as a bound if a preceding Git identity subprocess had a larger peak.

```sh
python3 tools/demo-parity/benchmark-stdio.py --backend llvm --variant select \
  --compiler-commit "$COMPILER_SHA" --runtime-commit "$RUNTIME_SHA" \
  --demo-root /absolute/atto-stdio-cli-demo.atto --demo-commit "$DEMO_SHA" \
  --carriers 1 --repeats 250 /absolute/compiled/enrich
```

The native LLVM/Cranelift CLI receives `--carriers N` as a trusted launcher
argument; .NET receives `ATTO_ROOT_CARRIERS`. The harness sets those
concretely before running. Run the real application's behavioral probes first, then benchmark each qualified
variant and backend with the same input and carrier count. Preserve actual native
build receipts alongside these measurements.

## Actual nine-variant native CLI matrix

Use `stdio-matrix.py` with clean Git snapshots of the demo, the compiler,
the specification and shared source. The LLVM and Cranelift lanes additionally
pin the native runtime checkout. The runner builds the compiler from its clean
checkout, invokes it, checks the emitted build receipt and binary/object hashes, and
executes the demo's exact golden (5), hosted (12), and quota (3) probes at
explicitly configured one and four main carriers. The actor pipeline also runs
three live failure/retirement probes at each carrier count. Each failure
preserves command, exit, elapsed time, stdout, and stderr. A per-variant JSON
and complete matrix JSON record the source and Git tree identities.

For example, .NET NativeAOT on macOS ARM64:

```sh
python3 -B tools/demo-parity/stdio-matrix.py \
  --backend net --rid osx-arm64 \
  --compiler-root /absolute/atto-source.net \
  --demo /absolute/atto-stdio-cli-demo.atto \
  --spec /absolute/atto-spec \
  --common-source /absolute/atto-common-source \
  --out /tmp/atto-cli-net-matrix
```

LLVM and Cranelift take `--backend llvm` or `--backend cranelift` and need
Cargo. `--compiler BINARY` skips the build for debugging; nothing then ties the
binary to the recorded commit, so the result is `PASSED_COMPILER_UNVERIFIED`
and the exit is nonzero. Both need a
`--runtime-root /absolute/atto-source.llvm` checkout containing the common
native source CLI linker. Supply native toolchain paths through their normal
environment variables. Use `--variant` for targeted debugging; a complete
nine-variant receipt requires omitting that option or selecting every variant.
The Java compiler is read-only for the current integration lane.

The specification/shared source identities record the context used for
qualification. The compiler's own embedded library source and actual linked
runtime remain bound to its build receipt. Run the previous Spin wave after
compiler/runtime changes. `PASSED_SUITE` records execution of this application
suite with matching receipts; it does not certify every language feature or
the independent review/merge gate.

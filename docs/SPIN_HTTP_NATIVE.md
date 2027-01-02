# Spin HTTP: .NET Native AOT implementation track

The end state is execution of the actual shared `oreslang-spin` and
`oreslang-http-routing` Oreslang sources on .NET and LLVM, including fresh
shared/isolated request actors and exclusive exchange ownership. Java is a
reference for behavior, not a runtime fallback.

## Implemented .NET host transport prerequisite

`runtime/Ores.Net.Runtime.Http` is a separate, optional Native-AOT-compatible
provider built on bounded HTTP/1.1 framing and the runtime's nonblocking
`SocketReadinessReactor`. The listening, read and write readiness registrations
are serviced by the existing shared actor carriers. A reserved
`HostContinuationScheduler` places transport continuations on those same
carriers. The ordinary actor dispatch queue remains independently bounded.

The transport owns connections and HTTP framing. Per-request opaque tickets are
bound to a destination `ActorRef` and generation. Claim requires the exact live
actor turn; a wrong actor cannot consume a legitimate ticket. Moving revokes
sender aliases before delivery. Request body bytes are copied into the receiving
actor's private unmanaged arena and the temporary transport copy is cleared.
Both shared and private routes have one writer and one pending response operation.

The provider bounds request admission, headers, decoded body/response sizes and
deadlines. It accepts Content-Length and chunked requests, rejects duplicate
framing and authority headers, and owns all response framing. The current
connection profile sends `Connection: close` after one response. A response
lifetime pin is retained until physical I/O retires. The request admission stays
live until the actor finishes or its deadline retires it. Shutdown cancels,
drains native I/O and actor retirements, and releases the continuation reservation.

The host resolver is an integration seam for compiled routes. The complete
Spin and router sources still require the general import and ownership work
below.

## Compiled receive and response continuation

`oresnet emit-http-actors-csharp input.atto --out HttpActors.g.cs` admits a
closed source profile for `define shared actor` and `define isolated actor` HTTP actors. The isolated HTTP handlers currently use the runtime’s shared private scheduling domain (the coarse isolation profile). A handler claims
its exchange, stages response headers, optionally reads the prebuffered
request body, awaits a single response and ends its actor. Header values can
come from a string literal or the current exchange's `request_id`. The
transport validates header names and values, bounds their aggregate size,
and owns message framing. The emitted source binds statically to the HTTP
provider and actor runtime. Response completion enters the same actor generation
as a fresh scheduler turn after the physical write releases its arena pin.

The additional `define unary http actor` profile checks the nominal
`receives HttpRequest sends HttpResponse` signature. The request grants only
read authority; returning the typed response stages a correlation-bound
payload. Successful frame validation and turn exit commit it on the carrier
scheduler. STOP or failed turn validation discards the staged bytes and pin.
The Native AOT guest probe includes the `UnaryEcho` declaration from Spin's
unary example. Reusable actors and general suspended receives still require
the full logical receive-permit and continuation implementation.

Run `bash verification/verify-http-actors-native-aot.sh osx-arm64` with a
compatible .NET 10 SDK. The probe publishes the generated handler code into
a Native AOT executable, drives concurrent real HTTP requests and checks
continuation affinity, admission quiescence and actor arena retirement. An
exchange loan across the suspension gate must be rejected before emission.

Faulted actors now release their HTTP admission after their terminal receipt.
The provider allows a request to report a failure and still recover capacity
after the actor is physically finalized.

## Reproduce the transport probe

Use .NET SDK 10 and the native compiler/linker for the host RID:

```sh
dotnet run -c Release --project verification/Ores.Net.Tests
dotnet run -c Release --project verification/Ores.Net.HttpProbe
dotnet publish verification/Ores.Net.HttpProbe -c Release -r osx-arm64 \
  -p:PublishAot=true -o artifacts/spin-http-native
file artifacts/spin-http-native/Ores.Net.HttpProbe
artifacts/spin-http-native/Ores.Net.HttpProbe
```

The HTTP probe starts real ephemeral loopback listeners and verifies fresh
shared/private actors, body ownership and transfer, sender revocation, wrong
owner and duplicate claim denial, retained-turn rejection, one response writer,
HEAD, body and response bounds, real fragmented and conflicting wire frames,
concurrent single-carrier progress, fault containment, deadlines, admission
retention/recovery and zero native arena leaks.
The existing async-only and blocking-wait scans include all runtime providers.
The local Native AOT result is macOS ARM64 evidence; Linux and Windows require
their own published binary executions.

## Same-root nominal ownership and frozen identity

`oresnet emit-owned-nominal-csharp guest.atto --out NominalProgram.g.cs`
checks nominal fields, implicit constructors, readonly and writable receivers,
typed arrays and checked projections, scalar and String operations, and tagged
Option/Result values before emitting C# for static Native AOT linking. `Shared<T>` preserves a real allocation identity;
`share! new T()` requires an immutable payload, `share! owner` for an already
shared handle preserves identity, and `take!` invalidates the source place.
Calls check declared parameter modes. Consuming constructor fields, array
insertion and explicit consuming formals require fresh owned values or a checked
`take!`/`share!` operation. Readonly array access and checked exclusive projection
loans retain distinct provenance from their owner. A conflicting write, growth
or move is rejected while a scoped loan remains accessible. Identity comparisons
require matching nominal shared types.

`python verification/verify-owned-nominal-native-aot.py osx-arm64` publishes
and executes the same three Shared identity cases used by the LLVM probe,
plus dynamic repeated allocation, checked owning collection projection, and identity
through a declared path-package import. `emit-owned-nominal-modules-csharp INPUT --root ROOT --out OUTPUT.cs`
uses the same authenticated package scope, direct dependency and export resolver
as the scalar module compiler, and records the exact source and manifest hashes.
Targeted negatives require a diagnostic category and absence of a generated
artifact. This is a same-root managed Native AOT subset. With a router checkout supplied via `--router-root`
the same script publishes and executes the real expected-output router guests
against their unmodified source graph. Explicit constructors, the broader generic
library surface, cross-actor frozen transfer and native non-GC heap regions
require further lowering.

## Compile and run the actual Spin HTTP application

The native source driver publishes the authenticated module graph, statically
compiled nominal classes and compiled HTTP actors into one Native AOT executable:

```sh
python verification/build-native-source.py osx-arm64 /path/to/atto-spin/examples/mixed.atto \
  --root /path/to/atto-spin --out /tmp/atto-spin-native
/tmp/atto-spin-native/AttoGuest
```

The generated root supervisor runs on the carrier scheduler. Each bounded
HTTP request enters a source-owned accept queue; the compiled Spin router and
application call `HttpHandler.dispatch` to choose the actual compiled actor.
Route and header metadata follows the generation-fenced exchange. Fresh shared
and isolated actors and bounded pooled handlers execute through the same actor
runtime. The source actor pool creates independent sealed state per incarnation
and executes on_start in that incarnation's physical turn. The compiler checks
state authority for critical-read/write scopes, prevents loan escape and emits
typed state callbacks.

A serial handler retains one logical receive permit through suspension. The
ordinary reentrant handler can admit another independently owned invocation
while the first is suspended. A monotonic timer registers with the existing
shared socket reactor and publishes only an invocation-specific continuation
token. The actor runtime reacquires the same incarnation's physical turn
before resuming guest code. Response retirement releases invocation-owned body
storage and settles the logical permit. STOP fences all outstanding tokens and
drains timer publications. The unary example returns its typed response after
validated receive completion and supports its source shutdown path. The
driver records exact source, manifest, compiler and binary identities in
`build-receipt.json`.

Use `python verification/verify-spin-source-native-aot.py osx-arm64 --spin-root
/path/to/atto-spin --out /tmp/spin-actor-profiles` to publish the four native
example graphs and run the existing mixed and actor-profile HTTP scripts. The
output contains each build receipt and captured suite output.

## Remaining source-level work (goal remains open)

1. Resolve/import and type-check the real Spin/router module graphs with pinned
   source identities, without source flattening or backend-specific rewriting.
2. Lower owning classes, immutable records, receiver methods, arrays, strings,
   `Result`/`Option`, route snapshots and typed handler slots into static CIL.
3. Lower fresh shared/private actors and async/await to owning actor continuations;
   cancellation and I/O completion must resume through the actor scheduler.
4. Bind source `http.listen`, accept, claim, metadata, body and response APIs to
   the provider with source/actor capability admission and runtime generation checks.
5. Add connection reuse, streaming body/response I/O, strict path decoding,
   captures/query/cookies/headers,
   middleware, protocol-generated responses, pooling and supervision as required
   by the actual Spin integration corpus. Preserve single-owner and lifetime rules.
6. Run the real unchanged Spin/router suites on .NET Native AOT and LLVM native
   output, including the common Java reference behavior and all ownership negatives.
7. Record exact source/compiler/runtime identities and executable evidence before
   changing backend manifests to supported. A host probe or rejection is not parity.

LLVM owning-local and control-flow work is proceeding in the existing
"Plan the Oreslang Spin HTTP" chat; this .NET checkout avoids its active files.

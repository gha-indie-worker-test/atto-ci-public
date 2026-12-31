# Process stdio as typed channel endpoints — v1 target

**Status: proposed normative target, NOT executable cross-backend parity.**
Companion: [I/O direction shorthand](io-direction-shorthand-v1.md),
[nominal `on is` ADT patterns](adt-is-variant-patterns-v1.md),
[unary checked reads](unary-read-expression-v1.md), and
[suspension effect aliases](susp-effect-shorthand-v1.md).
This deliberately continues existing Atto/Ores work (legacy Java stdio #540)
instead of creating another input/output channel runtime.

## Identity, direction and ownership

In a host-process CLI profile, resolve these names to **identity-stable,
context-owned endpoint capabilities**, not new channels on each lookup:

| Alias | Identity | Data capability | Guest access |
| --- | --- | --- | --- |
| `stdio.in` | `process.stdin` | `Channel<string>` readable only | checked `readch` |
| `stdio.out` | `process.stdout` | `Channel<string>` writable only | checked `writech` |
| `stdio.err` | `process.stderr` | `Channel<string>` writable only | checked `writech` |
| `stdio.meta` | `process.stdmeta` | `Channel<string>` writable only | checked `writech` |

`Channel<string>` denotes the nominal channel element contract, **not**
permission to invoke every operation on a process-owned endpoint.
The compiler checks `Readable<string>`/`Writable<string>` capability
directions: `readch stdio.out`, `readch stdio.err`, `readch stdio.meta`, and
`writech stdio.in, "x"` are errors. The three output streams retain distinct logical identities. The metadata
endpoint always exists in hosted programs; when no dedicated sink is configured,
it shares stderr's physical queue, ordering, lifecycle and budget. No global
ordering is guaranteed across distinct physical sinks. Each alias pair uses the
same logical endpoint and capability generation, not copied platform descriptors.
User code cannot close the process-owned descriptor by dropping an alias.

A channel read **does not return bare `string`**. On this CLI text
profile, `readch stdio.in`, `<< stdio.in`, `(stdio.in >>)`, and the
directional read binder must preserve the exact checked completed outcome
`Result<Option<string>, IoError>`: `Ok(Some(s))` for a value,
`Ok(None)` for normal EOF, `Err(e)` for failure/cancellation.
Do not turn EOF into `""`, silently unwrap, convert a typed
`Result` into text, or generate a dummy input message.

For the process text-output profile `writech` is a potentially suspending
checked write of one string value with `Result<void, IoError>` as its
completed outcome. The output endpoint may queue UTF-8 bytes, but
successful write admission is not proof of terminal rendering or durable
flush. A typed write result may not be discarded when the checker requires
inspection. The existing channel `try` and `nb` variants retain their
separate ownership/ready/Future contracts and must not be substituted.

## Dedicated metadata output — owner-directed target (2026-12-14)

`stdio.meta` and `process.stdmeta` designate the identical, write-only,
process-owned endpoint for metadata, separate from primary stdout and
stderr diagnostics. This is a third standard output, not a third total
stdio endpoint. Ordinary `write` and `write_line`, explicit checked
`writech`, buffering, implicit parking, cancellation, flush, ownership,
permissions and shutdown follow the existing output endpoint contract.
Static `stdio.print`, `println`, and `log` continue to target stdout.
Metadata is not supervisor CONTROL mail. It never grants a new ambient
host capability and must not implicitly expose secrets or tenant data.

**Owner-directed default binding (2026-12-14):** `stdio.meta` is a
non-optional writable channel. On hosted targets the trusted launcher resolves
its physical destination once at startup, before runtime-owned descriptor
allocation. A dedicated, explicitly authorized writable metadata destination
takes precedence; otherwise use stderr's existing physical sink. An Atto-aware
POSIX launcher may designate inherited fd 3 (or another explicitly authorized
descriptor); the mere existence of fd 3 is not evidence of authority. Never
claim an unrelated inherited descriptor. Explicit authorized stderr aliasing
uses the shared sink, not a second writer. Windows may provide an authorized
inherited handle; browser/worker hosts may inject a callback. The binding is
stable until process shutdown. A dedicated sink that later fails is not
silently rebound; checked operations report failure. If stderr itself is
unusable, the metadata endpoint still exists and reports checked I/O failure.
Never redirect metadata to stdout or silently discard it. A profile without process I/O retains its
unsupported-profile diagnostic. No framing beyond the existing UTF-8 string
and write_line contract is mandated; JSONL is optional.

Each distinct physical sink owns one bounded ordered queue and
admission/retirement state, under any shared aggregate budget. Fallback metadata
and stderr retain distinct logical identities while sharing physical queue
capacity, FIFO admission order, one writer, one seal and one flush. Their
physical shutdown receipts agree. Dedicated metadata has independent capacity
and ordering. A saturated physical sink must not prevent unrelated runnable
work or eligible writes to independent sinks. Orderly exit seals and drains
each authorized physical sink exactly once under the same bounded deadline and
sticky failure policy. No recursive reporting to the failed sink, duplicated
delivery, or automatic retry of a failed dedicated write through stderr.

This owner-directed API target is hosted `std` functionality, not a new
OS dependency in freestanding `core` or allocator-only `alloc`. Shared
portable source may describe the contract; target adapters own the actual
host binding. No full compiler or general guest parity is claimed.

**Restricted hosted-profile evidence (2026-12-14):** [JS compiler #1211](https://github.com/atto-lang/atto-source.js/pull/1211), [Rust compiler #2168](https://github.com/atto-lang/atto-source.rs/pull/2168) and [Wasm adapters #1044](https://github.com/atto-lang/atto-runtime.wasm/pull/1044) execute both metadata aliases for closed literal `write_line` guests with bounded records. [Shared capture oracle #2103](https://github.com/atto-lang/atto-platform-conformance/pull/2103) originally checked separate UTF-8 captures and unavailable admission; this historical policy is superseded by the fallback rule above. Native Linux Node guest subprocesses with an explicitly supplied fd 3 passed; no automatic descriptor discovery is standardized. [Formal partial-write and generation model #780](https://github.com/atto-lang/atto-spec/pull/780) is a finite serialized reference, not runtime refinement. These results do not qualify general `readch`/`writech`, dynamic values, tenant generation routing, Windows or other hosted backends.

### Metadata conformance additions (general typed target; not fully executed)

- Verify alias identity, write-only direction, no close on alias drop,
  shadowing, and checked error propagation for both names.
- Capture dedicated sinks separately; interleave both metadata aliases, assert
  exact UTF-8 bytes, LF only for write_line, FIFO within each physical sink.
  With no dedicated binding, assert combined stderr/metadata admission order,
  empty separate metadata capture, unchanged stdout and successful exit.
- Saturate dedicated metadata with a deterministic gate and one guest carrier;
  prove unrelated work and eligible stdout/stderr progress before release.
  In fallback, prove shared stderr capacity and cancellation, independent stdout,
  exactly-once admission/resume and physical retirement.
- Exercise absent and unrelated inherited fd (fallback), explicitly shared
  stderr, broken dedicated pipe (no rebinding), revoked and
  stale tenant grants, partial writes, shutdown timeout, and successful drain
  on both zero and nonzero exits. Never report failed delivery as success.
- Compile negative direction and unsafe critical/borrow cases. Repeat on Java,
  LLVM, Forge, .NET, Rust, Cranelift, Wasm and JS where supported; report
  unsupported profiles explicitly, including HDL without host stdio.

## Canonical stdout method spellings

The canonical source-level stdout method calls are both:

```atto
stdio.out.write("Hello");
process.stdout.write("Hello");
```

Both names resolve to the same authorized context-owned stdout endpoint.
Neither is a shorthand for stderr or a new host capability. For the
portable string-output profile, the same payload produces the same raw
UTF-8 bytes without an implied newline, with the same ordering and
failure behavior under the selected endpoint profile. Ordinary namespace
resolution applies: a shadowed name must not be treated as a privileged
host intrinsic. Preserve existing permission, cancellation, generation and ownership
checks and apply the implicit runtime parking rules below. These spellings do not add implicit
overloads, grant unrestricted host I/O, or establish the precise
return type of every existing implementation's write method.

New source examples and fixtures use one of these spellings, not
`stdio.stdout.write(...)`. Any compatibility acceptance of that older
spelling must remain explicit, not advertised as canonical. Historical
hash-pinned fixtures and receipts must retain their original bytes.
Formatter and LSP support must preserve either canonical spelling.

[Canonical stdout conformance candidate #703](https://github.com/atto-lang/atto-platform-conformance/pull/703)
adds independent raw-output, mixed-alias deferred cleanup, and trapped
task fixtures. These are target examples, not claims of compiled guest
parity. Unsupported profiles must fail closed and must not silently
substitute an unrelated output adapter.

## Static display utilities — owner-directed v1 target (2026-12-03)

These are namespace-level functions on the resolved built-in `stdio`, not
methods on a newly allocated object. They use the existing authorized stdout
endpoint and its existing implicit-parking, error, ownership and delivery
contract. No new descriptor, writer or ambient capability is introduced.

| Utility | Between arguments | Suffix | Zero arguments |
| --- | --- | --- | --- |
| `stdio.print(...)` | empty | empty | no output |
| `stdio.println(...)` | empty | LF (U+000A) | LF |
| `stdio.log(...)` | ASCII space (U+0020) | LF | LF |

For evaluated values v[0..n), let D(v) be the portable display text. The
record is D(v[0]) followed by each remaining display text preceded by the
mode separator, then the mode suffix. Insert separators by **argument
position**, not by nonempty content. Do not trim, quote strings, normalize
Unicode, replace NUL, add a platform CR, or suppress an already-present LF.
For example:

```atto
stdio.print("A", 42, true);
stdio.println("A", 42, true);
stdio.log("A", 42, true);
stdio.log("a", "", "b");
stdio.println();
```

The respective output byte strings are `A42true`, `A42true\n`,
`A 42 true\n`, `a  b\n`, and `\n`. The calls accept heterogeneous
variadic arguments; evaluate each exactly once, left-to-right, before
admitting this call's output. Display must preserve ownership: observing
a value does not move it or extend an unsafe borrow across parking.
Strings pass through unchanged; bool is lowercase true/false; signed
integers use locale-independent decimal with no leading plus or padding.
Aggregate, floating-point, custom display and spread rules require the
separately applicable type-specific contract; do not invent host-specific
representations or silently stringify an unsupported value. Unsupported
types must be rejected at compile time when statically known. The exact
display-trait name, return/error ABI and general spread grammar are not
changed by this section.

A successful nonempty record is admitted once, without another display
call's bytes interleaving through the shared stdout endpoint. A zero-byte
record has no output side effect (normal namespace/permission checks still
apply). This is logical endpoint ordering, not an OS-level guarantee that
a failing external sink cannot have written a prefix. A formatting or
quota failure must not publish a partial record. Use bounded byte
accounting, checked size arithmetic, bounded staging or equivalent
reservation, and release reservations exactly once on failure or
cancellation. No mandatory heap allocation, boxing, JIT, GC or scheduler
thread blocking; implement compile-time specialization where possible.
Do not park with an unsafe live loan. Preserve the existing I/O error ABI
and distinguish admission from flush. A shadowed `stdio` must use ordinary
name resolution, not receive builtin variadic privileges.

The portable profile shall accept zero arguments and at least 32 fixed
scalar arguments; larger calls are subject to an explicitly specified
profile limit rather than silent truncation. Existing Java tests reject
zero-argument println and therefore need deliberate reconciliation.
The host reference model in
[conformance/stdio-static-display-v1.mjs](../conformance/stdio-static-display-v1.mjs)
checks separator/suffix algebra and scalar display cases; it is not a
compiler, scheduler proof, or guest execution receipt.

### Formatting proof obligations

For a list of n already-rendered byte strings of lengths b_i, the
record length is sum(b_i) + max(0,n-1)*s + t, where s is 1 for log and
0 otherwise, and t is 0 for print and 1 otherwise. Induction on n proves
the separator count: extending a nonempty prefix inserts exactly one
separator of length s; extending the empty prefix inserts none.
The suffix is appended exactly once after the traversal. Thus
println(V) = print(V) followed by LF, including the empty list.
This proof is over display texts, not over evaluation effects,
allocations, scheduler state or OS delivery. The arithmetic must be
checked against byte quotas before record publication.

[Exact-byte compiled-guest target vectors](../conformance/stdio-static-display-v1.json)
are deliberately marked NOT_EXECUTED_REAL_GUESTS until each compiler
and target actually builds and executes them. Compare byte hex, not
trimmed console text.

Acceptance requires independently compiled real .atto guests on Java,
Rust, LLVM, Forge, Wasm, .NET, Cranelift and JS (where the selected profile
provides stdout); assert exact UTF-8 bytes, zero-argument behavior, mixed
values, empty strings, Unicode, NUL, embedded LF, existing aliases,
evaluation order, ownership, authorization, bounded admission, slow sink,
cancellation and terminal failure. Unsupported profiles must report a
diagnostic, never claim successful output. Existing async logging
interfaces and endpoint aliases are not redefined here.

## Default buffered output and implicit runtime parking

**Accepted language direction (2026-11-27).** The canonical stdout methods
and corresponding stderr methods use bounded runtime-owned buffered
channels by default. When space is available, admit the encoded payload
and return; when capacity is temporarily exhausted, park the logical
producer cooperatively until admission is possible, or report terminal
failure/cancellation. Fullness alone must not drop output, reject the
write, spin, sleep a carrier, or create an unbounded overflow queue.

Ordinary authorized `stdio.out.write(...)` and `process.stdout.write(...)`
(and stderr equivalents) are callable from ordinary functions, methods,
and routines without `suspends`, `susp`, `∂`, or `⧖`, directly and
transitively. No explicit `await` is required. Implicit runtime parking
is a compiler-known safepoint, not a language-level suspension effect.
The four effect spellings grant permission for explicit suspension, not a
requirement to suspend and not a return-type constructor. A suspendable
callable preserves its declared result type `T` (including `void` or an
explicitly declared `Future<T>`); an explicitly awaited direct call
produces that declared result. No implicit Future wrapping, flattening,
new task or mandatory Future allocation is implied. Runtime parking
requires resumability of ordinary transitive callers, including indirect
calls where a nonparking target cannot be proven. A missing suspension
modifier is not a guarantee of non-yielding execution.

### Ordinary output naming and carrier progress (owner clarification, 2026-12-13)

The ordinary buffered `write` and `write_line` operations on stdout
and stderr, including their resolved process aliases, require neither
`await`, a `_blocking` suffix, nor a new `parks` keyword or callable
annotation. They are callable directly from ordinary functions and
transitively from other ordinary functions. This narrow exception to the
explicit blocking-operation naming convention does not rename existing
explicit completion barriers or change their result/error ABI.

When capacity is available, admit the complete owned record and return.
On temporary fullness, retain the bounded payload and suspend the logical
execution at that exact call until admission or terminal failure. Do not
park the physical OS worker on the buffer: after retiring the current
execution frame, the worker can dispatch unrelated eligible work. A worker
may idle only under the scheduler's ordinary no-runnable-work policy.
A capacity notification racing frame retirement must not dispatch the
continuation early, lose the wake, or publish a second ready token.
Do not re-evaluate arguments or duplicate an admitted record on resume.
Keep implicit parking as compiler-inferred metadata, including indirect
call edges, and preserve the existing borrow/critical and I/O authority
checks. No new source-level function color is introduced.

The output driver owns admitted bytes and drains independently of guest
producers. Use readiness/completion reactors for genuinely nonblocking
sinks and a bounded blocking-I/O adapter for sinks that may block an OS
thread. Do not block a shared network reactor on a terminal, file or host
stream. stdout and stderr retain distinct bounded queues; dedicated stdmeta has a separate queue, while fallback stdmeta shares stderr's queue and ordering.
Orderly root return (including nonzero status) drains accepted records
under the existing shutdown/failure policy; an unsuccessful drain must
remain observable, not silently report delivery or recurse into the
failed endpoint. No cross-descriptor ordering or crash durability promise
is added.

For qualification, gate the sink deterministically with a tiny full
buffer and use one guest worker. An ordinary unannotated writer and an
ordinary transitive caller must park without any source-level suspension
marker; another eligible task must run on that worker before capacity is
released. Verify exact output, retained locals, once-only argument
evaluation and admission, cancellation/retirement races and the unchanged
diagnostics for explicit suspension in an ordinary callable. Repeat for
stdout, stderr, stdmeta and their aliases. These are target requirements, not
evidence that current compilers already implement them.

The [single-carrier progress model](https://github.com/atto-lang/atto-platform-conformance/pull/2000)
includes a gated profile in which neither output sink releases capacity
until an unrelated task has executed. The [Java runtime regression](https://github.com/atto-lang/atto-source.java/pull/3740)
exercises two simultaneously saturated output sinks using the existing
one-carrier scheduler. These are distinct from compiled-guest acceptance;
neither permits claiming source-level lowering or cross-backend parity.

This is not permission to call arbitrary explicit-suspending functions
without their declared effect. Explicit checked `readch` / `writech`
and other explicit suspension operations retain their existing rules.
Do not change method result types or error ABI as part of this decision.

Compiler implementation must preserve two independent facts: explicit
source suspension and implicit runtime parking. Propagate both through
resolved call edges, recursive components and specialized callback
targets; ordinary error handlers must not erase either fact. Dynamic
or unresolved calls cannot prove nonparking. Pure/effect-free admission
must still reject output; an absent suspension annotation grants no
I/O authority.

Cancellation of a FIFO head must release its reservation and advance a
fitting successor without waiting for an unrelated sink completion.
Terminal shutdown failure must settle outstanding delivery/flush
receipts without later reporting success for those failed receipts.
Host bytes already written cannot be undone. Tests distinguish
admission, physical delivery and continuation dispatch.

Implementation requirements:
- One ordered admission/consumer path per descriptor, shared across aliases
  and all adapters. Distinct physical sinks have separate order; fallback stderr and stdmeta share admission order; use finite
  item, byte, in-flight and waiter budgets, including retained payloads.
  A producer may retain a bounded owned payload while waiting; charge
  all retained memory. Oversize records and permanent quota failures
  are explicit errors, not waits that can never complete.
- A consumer must be able to drain independently of parked guest producers.
  Fair wakeups, cancellation and generation fencing must prevent duplicate
  admission, stale resume, lost wakeups and permit leaks. Do not park
  while holding a scheduler lock or a shared/critical borrow that makes
  suspension unsafe; statically reject potentially parking calls in such
  regions unless nonparking admission is proven. A runtime guard must
  fail before committing output if parking would violate an invariant.
- Compiler lowering must propagate internal resumability through ordinary
  callers, preserve locals and cleanup across parking, and avoid actor
  mailbox reentrancy. This is required even for AOT/NativeAOT and
  stackless Wasm; a synchronous host import is not sufficient proof.
  No mandatory GC, JIT or OS-thread-per-actor. Preserve per-actor stack
  and heap ownership, isolation, existing host grants and error ABI.
- Successful admission means acceptance, not durable delivery. A stalled
  sink must not prevent unrelated authorized actors/tasks from progressing.
  Broken/closed sinks, revocation, cancellation, flush and shutdown must
  have bounded resource retention and observable failure; never silently
  discard successfully admitted records during normal successful drain.

Backend acceptance: run an ordinary unannotated direct and transitive
caller with a deterministic tiny queue and gated consumer. Fill the
queue; show the next write parks, unrelated guest work progresses,
release the sink, and show exactly-once wake/admission and exact mixed-alias
output. Repeat for stderr, stdmeta, cancellation, sink failure, unsafe critical
regions and process shutdown. Measure item/byte/waiter high-water marks.
Reject explicit suspension in unannotated callers as before. Include
real compiled guests and actual scheduler traces on each supported
backend, not merely a host queue model or parser acceptance.

## Reactor-owned delivery and normal process exit

The owner-approved buffered method direction also covers ordinary `stdio.out.write_line(text)`, `stdio.err.write_line(text)` and `stdio.meta.write_line(text)` and their process aliases. Encode the text and append exactly one LF as a single logical record. These methods do not require explicit await; admission may cooperatively park under bounded pressure as above. Preserve the resolved method's checked error ABI; do not silently discard a mandatory error result. Explicit stream completion and checked channel operations remain distinct.

The runtime's NIO reactor owns readiness, progress and flush orchestration for each authorized output descriptor, not the producer's actor or application task. Use the existing ordered endpoint consumer; no second unordered writer. A host sink that can block (including redirected regular files or host wrappers) must use a bounded authorized I/O worker, not a reactor/carrier thread. Keep the in-flight record and its byte credits until physical retirement; partial writes advance a byte offset and retry only the unsent suffix. Fair progress must be independent across descriptors and unrelated actors.

Normal return from main, including a nonzero application exit, initiates runtime-owned shutdown: quiesce authorized producers, seal all authorized output endpoints, drain all admitted records and finish host flush before publishing successful drain. The shutdown deadline is bounded by the target policy. Pending admissions not committed at seal settle explicitly; queued and in-flight records cannot silently disappear on a successful drain. Sink failure or deadline expiry is sticky, observable and cannot become success on a late physical completion; late completion may only retire its own credits. A zero application exit must not conceal output failure; preserve an existing nonzero application status and report secondary failure through the authorized runtime reporting policy, without recursive reporting to a failed stderr. Abrupt external termination is outside the normal-exit guarantee. Delivery means host sink acceptance, not terminal rendering or storage durability.

An explicit awaited flush is a completion barrier, not a prerequisite for each ordinary write. The precise checked method ABI follows the applicable endpoint profile. This section is a normative target, not a claim of guest/compiler implementation.

The [finite shutdown model](../conformance/stdio-reactor-shutdown-model-v1.mjs) checks independent output endpoints, partial byte progress, sticky failure and exit gating. It does not establish OS or scheduler liveness, deadlines, physical flush, or compiler parity. Require real compiled guests with a stalled pipe, unrelated runnable work, broken pipe, exact diagnostic bytes at nonzero exit, and explicit flush before claiming implementation.

## Text and frame portability

The portable CLI text profile uses UTF-8 and LF-delimited stdin records;
a trailing CR immediately before LF is removed consistently, and EOF
delivers a final nonempty unterminated record **once**, then `Ok(None)`.
An empty line is `Ok(Some(""))`, distinct from EOF. A NUL is data,
not termination; malformed UTF-8 and input record quota overflow are
checked `IoError` conditions, never lossy or silently truncated.
The maximum allowed record length is an explicit, finite target-profile
configuration, not a platform-dependent implicit truncation. Writes
encode the supplied string as UTF-8 with **no implicit newline**.
To transport raw bytes or use different framing, choose explicit typed
byte adapters rather than passing `Bytes` to `Channel<string>` or
pretending arbitrary OS read chunk boundaries are portable message frames.

## Suspension, consumer lease and error handling

`pub susp fnc` and `pub suspends fnc` admit the same suspension effect.
`readch` / `writech` may suspend under backpressure or no input;
read/write readiness is implemented by continuation registration and an
event/reactor/host callback, **never blocking a scheduler carrier**.
`using io, suspend` (where enforced by the current effect profile)
and actual host permissions are separate obligations. `suspends` is not
an ambient grant to access process file descriptors.

`stdio.in.stream()` is a single-consumer pull-stream adapter over that
**same** stdin endpoint. Claim one exclusive reader lease per process
input endpoint per generation. Do not allow simultaneous `readch`,
`nb readch`, directional input extraction, or another active stream
subscription to race the stream adapter. Deny a competing consumer
before consuming bytes or registering a waiter; release the lease on
stream cancellation/drop/terminal EOF. `stdio.in` and
`process.stdin` share this lease. One active `readch` call may
claim/release the lease as part of its operation. Cancellation must
detach waiter ownership and avoid lost or duplicated records.

A write's queue is bounded in both items and bytes. A paused sink
backpressures its producer cooperatively, without sleeping, spinning,
unbounded buffering or borrowing a mutable payload across suspension.
Writes are admitted exactly once, checked for close/quota/cancel races.
Flush and process-exit drain are separately specified; never block an
actor carrier or claim durability from queue admission. On Unix,
broken pipe/SIGPIPE must surface as a checked error, not kill an
untrusted TenantVM or crash the shared process.

## Type-safe one-record echo target

This is a **target fixture**, not proof of current source compiler support:

```atto
pub suspends fnc main(): int using io, suspend {
  val input = stdio.in;
  val output = stdio.out;
  val prompt = writech output, "Echo the next input item:";
  return match prompt over
    on Err(_) -> 10,
    on Ok(_) -> match readch input over
      on Ok(Some(item)) -> match writech output, item over
        on Err(_) -> 12,
        on Ok(_) -> match writech stdio.err, "echo complete" over
          on Ok(_) -> 0,
          on Err(_) -> 13
        end
      end,
      on Ok(None) -> 11,
      on Err(_) -> 14
    end
  end;
}
```

The originally proposed unchecked `val item = readch input;
writech output, item;` is **not type-correct** for the fallible
channel contract: `item` is a `Result<Option<string>, IoError>`.
The compiler must report a payload type error, not stringify a Result,
hide EOF, or invent auto-unwrapping. Future explicit `?` propagation
may shorten this example only when the enclosing callable return type
supports it. The `stdio.in.stream()` path is an **alternative**,
not an additional concurrent stdin reader.

## Checked result matching with `on is`

Both `on Ok(value)` and `on is Ok<value>` match the same **nominal**
`Result` tag; both `on Some(item)` and `on is Some<item>` match the
same `Option` tag. The `<...>` token here is a **pattern binder**,
not a generic type argument or a dynamic extractor. `on is Ok<_>`
discards the successful value of either `Result<void,IoError>` or
`Result<T,IoError>`; it never unwraps the Result itself. `on is None`
is EOF; `on is Some<item>` may match an empty string. Nested syntax:

```atto
on is Ok<_> -> match << input over
  on is Ok<line> -> match line over
    on is Some<item> -> item,
    on None -> "",
  end,
  on is Err<error> -> "",
end
```

This illustrates a branch inside a larger `match` expression, where an
enclosing callable returns `string`. The `""` branches are an
explicit application fallback, **not a channel EOF sentinel**.
Implementation/negative rules are in
[nominal `on is` ADT patterns](adt-is-variant-patterns-v1.md).

## Tenant security and profile rules

All four endpoints are capability-scoped to an authorized process/root
context. Mutually untrusted tenant actors have **no ambient** host
`stdio`/file-descriptor access merely because `process.stdin` exists.
An authorized host broker may explicitly grant a tenant-generation-scoped
redirected endpoint with operation, byte, queue, lifetime, and revocation
limits. It must never expose a raw OS fd, unrelated tenant's input, another
tenant's stderr or metadata, or a mutable shared channel reference. Check capability
before starting I/O or allocating unbounded work. Stale-generation uses,
post-revocation writes and process-global fd inheritance must fail closed.
Actor-local `io.*` and supervisor CONTROL mail are distinct from
`stdio.*`; ordinary process I/O is not actor CONTROL mail.

A browser/Wasm or JS worker with no host stdin uses an explicitly
authorized injected port/stream; no fabricated `process.stdin` or
unvalidated imports. HDL/synthesis and other targets with no process
stdio must reject with an explicit unsupported-profile diagnostic
(`E_UNSUPPORTED_PROFILE`), not synthesize shared-process I/O.
A backend claiming the host-process CLI profile must implement the
typed, suspending, checked semantics above.

## Parity and negative gates

1. Parse both `susp` and `suspends`, namespace aliases, and
   `readch`/`writech` independently of `<<`, `>>`, and `pipe`.
2. Compile and **execute** the echo fixture from real `.atto` on a
   host CLI profile; drive one UTF-8 record, empty line, EOF, trailing
   unterminated line, CRLF, Unicode, and NUL, and assert status and
   exact stdout/stderr bytes. No implicit prompt newline.
3. Reject writing the unread `Result<Option<string>,IoError>`,
   wrong-direction endpoints, explicit suspending channel operations in a
   non-suspending callable, missing `io`
   permission, parallel stdin consumers, and wrong-tenant grants.
4. Instrument blocked read/write registration to prove no parked
   carrier, no busy polling, bounded queue memory, exactly-once
   resume/commit, cancellation before/after readiness, and broken pipe.
5. Ensure alias object identity and a single consumer lease across
   `stdio.in`, `process.stdin`, and `stdio.in.stream()`.
6. Record exact compiler commit/tree, target toolchain, guest
   executable, I/O bytes/exit, negative diagnostics, and nonempty
   executed CI job steps for each backend. Host-side reference models,
   code-search excerpts, parser-only acceptance, or previous SHA
   receipts **never** establish parity.

**Backend status on authoring:** no new compiled guest or runtime receipt
has been supplied by this document. Preserve `NOT_EXECUTED` until a
verified target-specific test run establishes otherwise.

## Compatibility gate: existing browser stdout subset

The existing Rust/Wasm browser compiler's draft `stdio.out` subset
([atto-source.rs #176](https://github.com/atto-lang/atto-source.rs/pull/176))
lowers `writech stdio.out, value` and `stdio.out << value` to the
already-supported `stdio.print` import. That particular scalar print
operation has been admitted in **non-`susp` callables** and does not
provide a checked `Result<void,IoError>` for process-stdout close,
quota, cancellation or flush. It is **not** the full endpoint API here.

Introducing a checked, potentially suspending `writech stdio.out`
outcome is therefore a **source-visible API/ABI migration**, not a
drop-in compiler optimization. Before merging any implementation:
version the new typed host import, audit old stdout fixtures/call sites,
preserve a documented legacy-print adapter where needed, and require
positive/negative compiled-guest receipts for both forms. Never
retroactively claim the old non-suspending `stdio.print` test is
evidence of the new checked channel contract. If the language decides
to keep `stdio.print` permanently, its weaker admission-only
semantics must remain an explicitly distinct API rather than changing
the read/write channel rules.

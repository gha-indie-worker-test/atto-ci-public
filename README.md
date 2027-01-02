> **AI agent instructions (organization-wide):** Before working on code, issues, or pull requests, read and follow the [organization `AGENTS.md`](https://github.com/atto-lang/.github/blob/main/AGENTS.md), including its **merge-first stealth-development policy**. Honor any repository-local `AGENTS.md`, explicit holds, and GitHub-enforced rules.

# atto-source.net

## Guest execution requirements

[Atto execution policy](https://github.com/atto-lang/atto-spec/pull/951) requires **full guest AOT** even during development and debugging. OresVM dispatches compiled entries. No Atto interpreter, first-use compilation or fallback is permitted. Reject unsupported paths before emitting executable code.

JIT may only optimize existing compiled paths or instrument authorized side effects such as logs and traces. Sealed images forbid both forms of JIT. Test the same artifact with JIT disabled first. Compare results, errors, application effects and cleanup after enabling and removing optional probes. Qualify guest and process zero-GC separately.

**Dependency linkage and call dispatch are independent.** Static linkage includes a dependency in the image. Dynamic linkage binds an authenticated, ABI-compatible precompiled module before its initializers run. Either can use a fixed call target or select among admitted compiled targets at runtime. For example, a shared library can export one fixed function, and a static executable can use a vtable. Mixed linkage chooses per dependency. Sealed builds require static guest linkage but still permit closed dynamic dispatch. Neither choice authorizes runtime compilation or live rebinding. Only actors may upgrade under the separate generation protocol. See [package linkage](https://github.com/atto-lang/atto-spec/blob/main/language/package-linkage-profiles-v1.md).

Inspect guest reachability in the NativeAOT image. Test the cold callback and exception paths without dynamic method emission. NativeAOT alone cannot establish absence of CLR collection.


AttoLang compiler backend targeting .NET CIL and Native AOT on Windows and Linux.

## Canonical AttoLang naming and specification

This is the canonical [atto-source.net](https://github.com/atto-lang/atto-source.net) home. Use `.atto` source, `atto-*` names, and `https://github.com/atto-lang/atto-source.net.git` for Git remotes. Historical naming is not part of current usage documentation.

AttoLang (formerly Oreslang / ores-lang) uses `atto` as the canonical developer CLI and `attoc` as the compiler CLI where implemented. These are naming targets, not a claim that this backend installs both commands. Preserve historical executable, fixture and ABI identifiers until compatible replacements are independently tested. Record exact source head, actual executable names, help/version support, valid and invalid `.atto` inputs, and alias equivalence before certifying CLI parity.

- **Normative contract:** [atto-spec](https://github.com/atto-lang/atto-spec), including the versioned ownership, borrowing, equality, lifetime, effects and module-constant contracts. New implementation work must use these specs, not old backend examples.
- **Guest parity:** [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance) and [atto-compilers-parity-testing](https://github.com/atto-lang/atto-compilers-parity-testing). Pin the exact source/tree and toolchain; distinguish passed, failed, unsupported and not-executed outcomes.
- **Shared and target requirements:** [atto-common-source](https://github.com/atto-lang/atto-common-source) and [atto-target-profiles](https://github.com/atto-lang/atto-target-profiles). Parser-only acceptance and host-only tests do not prove guest execution.

## Scope

This repository is the AttoLang ecosystem home for:

- CIL lowering, Native AOT workflows, actor runtime integration, and platform contract tests.
- Compatibility with the [canonical language specification](https://github.com/atto-lang/atto-spec) where applicable.
- Evidence-based tests, benchmark results, and cross-backend conformance reporting.

## Architecture and compatibility

AttoLang is designed around actors, explicit ownership, and portable concurrency semantics. Backend-specific optimizations must not silently change the shared language contract. Runtime capabilities, target restrictions, and unsupported features should be documented explicitly.

## Building and testing

Consult the checked-in source tree and CI workflows for verified commands and supported targets. Add target-specific build instructions and exact-head execution results as they become available; do not treat a passing host-unit test as proof of guest-language conformance.

For a NativeAOT hosted source guest, the legacy `ATTO_ROOT_CARRIERS=4`
configures four carriers in each shared and private actor domain (1–256).
Unset it to use the processor-derived defaults. Root continuations and socket
readiness use shared carriers in this legacy mode.

An `isolated` general actor does not use those carriers. It has a pool of its
own with one carrier, which runs its turns and serves its timers, and nothing
else. The thread is named `own:` and the name of the actor, starts with the actor
and ends with it. `ATTO_ISOLATED_ACTORS` limits how many may live at once: 64
by default, 0 to 1024. A spawn past the limit fails with `E_SPAWN_QUOTA`, which
`trap!` can take. Isolated HTTP actors, and actors whose state is saved by key,
still share the isolated pool.

A general actor may start tasks and use `task scope { }`. Its tasks run on the same
pool as its turns: the shared one for a shared actor, its own for an `isolated`
one. They end with the actor, and it may have 128 of them at once. A task cannot
read the state of the actor or keep `self`; it gets what it needs when it starts.

When a child of a `task scope` fails, its siblings are cancelled and the body stops
at its next wait. `catch` and `trap!` in the body do not see that failure, unless
the body awaits the failed child itself.

`defer` and `finally` run on every way out, also when a task is cancelled, and may
wait if they are written in a `susp` function. They do not run after a panic inside
an actor. An error that leaves a `defer` is a panic.

A program can also start threads of its own, for long computation that should not
occupy a pool:

```atto
let handle = thread.create(count_primes, 1000000) with { name = "primes"; }.run();
let count = await handle.join();
```

`ATTO_THREADS` says how many may run at once. Without it there are none, and `run`
fails. `name` has 1 to 15 bytes, and `stack_size` 256 KiB to 1 GiB. A thread that is
not run, or a handle that is not joined, does not compile. The function takes one
argument, does not suspend, and does not print. If the wait for a thread is
cancelled, the thread runs to its end and its result is dropped. The program ends
after its threads, except when it is told to stop.

When the program gets SIGTERM, waits in `main`, in tasks and in general actors are
cancelled. Mail that an actor had not begun is dropped, and its `tear_down` runs.
The same happens when `main` fails. Stderr then says how many messages were not
handled.
After the signal, cleanup has five seconds for its own waits. Then those are cancelled too.

`ci/test-shared-programs.sh` runs programs that the other compilers run too.

The experimental split launcher accepts the complete triple
`ATTO_CONTROL_CARRIERS=2 ATTO_SHARED_CARRIERS=3 ATTO_ISOLATED_CARRIERS=4`.
All three counts must be positive integers with a combined maximum of 64.
A partial triple or a triple mixed with `ATTO_ROOT_CARRIERS` is rejected
before guest execution. The control pool owns root and provider continuations
and transport socket polling, and the separate shared and coarse isolated
pools admit actor turns and poll their own lazily activated actor timers.
HTTP requests and responses still transfer through the control-owned socket
transport; HTTP timer and actor-stage helper wakeups return via their owning
actor pool. This bounded profile uses one trusted isolated pool. There is no
separately dedicated reactor thread. Carrier creation is lazy,
so configured capacity and physical started carriers can differ.

Set `ATTO_SCHEDULER_RECEIPT` to an absolute, nonexistent file path when using
the complete split triple. The host exclusively creates the file and records
actual per-pool capacity, started carriers, managed carrier identities,
work items, categorized host and actor work, HTTP-specific wake segments
(`http_actor_wake_segments`), polling activity and pending retirement state.
Work items count physical dispatch callbacks and are not interchangeable
with logical actor turns. `completed` means the hosted guest returned without
an exception. `drained` describes physical runtime and reactor retirement
independently, including a guest that failed. The host transport reactor has
its own `reactor_disposed`, `reactor_failure`, and pending counts. A pool's
`owned_timer_reactor`, when activated, records actual pending registrations,
physical disposal and its separate failure. `actor_timer_reactors_disposed`
and `actor_timer_watches_and_timers` summarize this retirement evidence.
A null timer reactor indicates that the pool never activated one.
`retirement_failure` reports separately. A failure to capture, write or close
this diagnostic is reported on stderr without replacing the guest outcome.

The public `CaptureDispatchTopology()` snapshot always exposes configuration,
started carrier identities and real aggregate work, running and queued
counts. Detailed counters are available only with `CaptureTopology=true`,
indicated by `DetailedMetricsCaptured`. Unavailable detailed values are null.

## Text Lambda worker

`oresnet compile-lambda` takes one public `invoke(String event): String` with
literal `if event == "…" do return "…"; fi` guards. It is linked into
`host/Ores.Net.LambdaNativeHost`, which answers one request with `--invoke TEXT`
or many with `--worker`, over length-prefixed frames on standard input and
output ([contract](contracts/v1/dotnet-worker-v1.json)). Frames are at most
1 MiB and calls at most 30 seconds.

A worker process separates trusted and semi-trusted code. Untrusted code also
needs an operating system sandbox; see [isolation](docs/DOTNET_ISOLATION.md).

## Project status

This README describes the repository's intended responsibilities. Feature support and release readiness must be established from implementation, tests, and CI evidence rather than this description alone.

## Related repositories

- [AttoLang organization](https://github.com/atto-lang)
- [Language specification](https://github.com/atto-lang/atto-spec)
- [Platform conformance](https://github.com/atto-lang/atto-platform-conformance)
- [Commercial infrastructure](https://github.com/atto-co)

## Repository ownership and contribution routing

**Belongs here:** .NET/CIL backend, NativeAOT compilation, explicit dotnet host-library imports, actor arenas and lifecycle implementation, and .NET-specific compiler tests.

**Belongs elsewhere:** Java/Graal host imports, LLVM lowering and portable language semantics belong in atto-source.java, atto-source.llvm and atto-spec respectively.

**Security and portability boundary:** Do not equate NativeAOT with zero GC: require ownership/capability checks, bounded actor-local heaps/stacks, deterministic reclamation and executed negative tests.

AttoLang is the canonical project identity; use `.atto` and `atto-*` names in current documentation. Do not duplicate normative semantics from [atto-spec](https://github.com/atto-lang/atto-spec).

**Evidence gate:** record exact compiler/runtime head and tree, target/toolchain, nonzero executed steps, positive and negative guest results, and explicit passed/failed/unsupported/not-executed states. Host-only CI and `steps=[]` do not establish guest support. README scope is not a feature-completeness claim.


## Zero-GC execution options

See [zero-GC options and qualification gates](docs/ZERO_GC_OPTIONS.md) for host versus guest collection, AOT, large external regions and evidence requirements (TARGET / NOT_EXECUTED).

<!-- shared-stdlib:begin -->
## Shared core, alloc and std source

Portable library code for this compiler is maintained once in
[atto-lang/atto-common-source/stdlib](https://github.com/atto-lang/atto-common-source/tree/main/stdlib)
and shared by every `atto-source.*` compiler. The target is that 50–80% of this
repository's `core`, `alloc` and `std` code comes from there
([plan](https://github.com/atto-lang/atto-common-source/blob/main/docs/STDLIB_SHARING_PLAN_V1.md)).

* **Write new portable library code in atto-common-source, not here.** That covers
  algorithms, data structures, policies, codecs and checked arithmetic written in Atto.
  This repository keeps only compiler-specific code: compiler primitive bindings,
  runtime adapters, backend-only exports (an `extension`) and workarounds for a
  language feature this compiler lacks (a `variant_reason` naming the feature).
* **Files listed in [`vendor/atto-stdlib/lock.json`](vendor/atto-stdlib/lock.json) are
  pinned copies.** Fix them in atto-common-source, then update the pin. CI rejects
  local edits to them.
* Before adding a library file, check whether atto-common-source already has it.
  Never copy a library file from another compiler. Move it to atto-common-source instead.

```sh
T=../atto-common-source/tools/atto-stdlib/Cargo.toml
cargo run -q --manifest-path "$T" -- --compiler . sync --upstream ../atto-common-source --revision <common-commit>
cargo run -q --manifest-path "$T" -- --compiler . check --upstream ../atto-common-source
cargo run -q --manifest-path "$T" -- --compiler . ratio --list 20   # shared fraction and largest local files
```

Programs can import every file in the lock by its name in atto-common-source, for example
`import module deque from "atto.alloc/deque";` or `import class Deque from "atto.alloc/deque";`.
For extensions, variants and the lock format, see
[shared core, alloc and std source](https://github.com/atto-lang/atto-common-source/blob/main/docs/SHARED_STDLIB.md).
<!-- shared-stdlib:end -->

---
layout: whitepaper
title: "Rapid Deployment Through Hot-Swappable Actors"
permalink: /whitepapers/69-rapid-actor-deployment.html
description: "How atto deploy ships one actor into running processes: what Erlang, Cloudflare, Orleans, Temporal, Facebook Sigma and Linux livepatch do in practice, and the base-plus-manifest model that records exactly which commits are running."
---

# Rapid Deployment Through Hot-Swappable Actors

**Technical Papers · Paper 69 · Version 0.11 · 31 December 2026**  
**Status:** Partly implemented. `atto deploy` can load, ramp, promote and roll back an actor version in running native processes compiled by the LLVM or Cranelift backend, on one machine or several, by hand or as an automatic canary. The runtime underneath it (versioned code routes, canary cohorts, state migration, automatic canary control and operation receipts) is tested in one process on the LLVM, Cranelift, Java and .NET backends. A promoted version can survive a restart. Signed artifacts and durable receipts are not implemented yet. See [Implementation status](#implementation-status-december-2026). The prior-art sections describe other systems as documented by their maintainers.

## Summary

`atto deploy` replaces the code of one actor type inside processes that are already running. It does not start new production processes. It builds the changed actor into a signed artifact and pushes it to every process in the target service. Each process loads the artifact next to the current version and sends a chosen slice of traffic to it. The new version is then promoted, or the operator rolls back by routing traffic away from it.

Erlang/OTP has offered in-process code replacement for decades, and Facebook ran it for Sigma. The Linux kernel uses it for live patches. Most teams that could use it still prefer rolling restarts, because the hard parts are state conversion, compatibility between versions and unloading old code. This paper describes how other systems handle those parts and the rules `atto deploy` adopts. It also sets out the model that answers "which commits are running in this process?"

<figure class="wp-figure">
  <img src="/whitepapers/assets/69-rapid-actor-deployment.svg" alt="One running process built from base build a91c0e2 with deployment manifest number 18. The router sends 99 percent of pricing traffic to the stable pricing artifact from commit 3e0b7a1 and 1 percent to the candidate from commit c42d9f0. Inventory still runs from the base build. The manifest records which artifact each actor type runs." width="1200" height="560" loading="lazy" decoding="async">
  <figcaption>A process is a base build plus an ordered manifest of actor overlays. The canary runs inside the existing process. <a href="/whitepapers/assets/69-rapid-actor-deployment.svg" aria-label="Open full-size diagram for paper 69">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Implementation status (December 2026)

The portable rules are written once in Atto, in the shared standard library (`atto-common-source`), and every backend checks itself against the same test vectors:

- `stdlib/core/deploy_route.atto` assigns keys to versions with `splitmix64(key ^ salt) mod 10000`, in basis points, and uses a routing epoch for compare-and-swap (#318, vectors in `contracts/v1/hot-deploy/`).
- `stdlib/core/canary_control.atto` holds the automatic promote and roll-back rules (#515, 4,608 vectors).
- `stdlib/core/deploy_receipt.atto` handles operation IDs and receipts, so a controller that lost a reply can find out what happened (#579, 610 vectors).
- The supervisor/child boundary is an explicit state machine (#517).

What runs today, in a single process:

| Backend | Implemented | Main PRs |
|---|---|---|
| LLVM (native) | Per-type ABI descriptor; code route switched at the next turn; leases on old code; canary cohorts; supervisor restart onto the routed version; derived state migration with a byte budget; automatic canary controller; operation receipts; image loading only when its SHA-256 matches the expected digest; `on_start` once per incarnation (restart runs it again, upgrade and rollback do not) | llvm #2145, #2146, #2254, #2492, #2514, #2660, #2664, #2671 |
| Java | Code route for compiled source actors with derived migration; canary cohorts over real `.atto` guests; automatic canary controller; operation receipts | java #3934, #3947, #4078, #4083 |
| .NET | Code route over adopt/migrate; canary cohorts; hot upgrade between `.atto` actor versions linked ahead of time; automatic canary controller; operation receipts; image loading by SHA-256 without a JIT; live upgrade of a single general actor with declared state migration, on the JIT runtime only | net #1263, #1265, #1273, #1276, #1350, #1351, #1369, #1383 |
| LLVM and Cranelift, programs with general actors | One shared native runtime, so a program of either compiler can load images built by the other. Live upgrade and rollback of a single actor; rollout by share of one actor type; declared state migration; automatic canary; `atto deploy` with one cohort per actor type | llvm #2678, #2680, #2735, #2741, #2751; cranelift #1216, #1224, #1245 |
| Rust | Compile-time upgrade check only (rs #2453). No live upgrade | — |

The compiler-side check (CBC21, atto-spec #680) compares the old and new state manifests before anything is staged. It is merged on LLVM (#2508), Java (#3953), .NET (#1349), Rust (#2453) and Cranelift (#1204, library only). LLVM, Java and Rust give the same verdicts on a shared set of test changes. .NET and Cranelift have each been checked against their own runtime. Some changes are refused at staging: a new field that only the candidate's `on_start` would assign is one (LLVM #2671, Java #4097). Upgrades that change the state layout are promote-all or abort-before-routing (status 9, `ROLLBACK_UNAVAILABLE`), with no partial canary, because rolling back would need a reverse migrator. In programs with general actors the source can declare both directions, with `upgrade from` and `downgrade to` blocks. Such a change can be tried on a share of the actors and taken back.

On LLVM, an operator can drive this from another process (llvm #2687, atto-deploy.rs #9, atto-cli #93). The host program opens a Unix socket that only its own user can reach, and the commands go through it:

```text
$ export ATTO_DEPLOY_SOCKET=/run/user/1000/quotes/deploy.sock
$ atto deploy stage   --cohort quotes --image quotes-v2.so --sha256 7be1…   # loaded, no traffic
$ atto deploy traffic --cohort quotes --percent 10                          # 10% of the actors
$ atto deploy traffic --cohort quotes --percent 100
$ atto deploy promote --cohort quotes                                       # or: rollback, then abort
```

Every change carries an operation ID and the routing epoch it was based on. If a reply is lost, the command sends the same request again under the same ID, and the process does not run it twice. If no reply ever arrives, the command exits with status 3 and prints the ID, and `atto deploy receipt` then shows what happened.

The test for this runs 48 actors in one process that keeps its PID throughout. It deploys a good version and promotes it, refuses a partial rollout of a layout change, and rolls back a version that gives wrong answers after it reaches 10% of the actors. It also drops replies on purpose. It checks function only, not speed or load.

The version can also come straight from source (atto-deploy.rs, `--source pricing.atto`). The command compiles the actor, hashes the image it just linked and stages it. The same source and tools give the same digest. Given the manifest of the version in use, the compiler refuses a new version whose state layout cannot take over from it, before anything reaches a process.

Programs with general actors work the same way (llvm #2751, atto-deploy.rs #16). Such a program can have up to 64 deployable actor types. Each type is a cohort with the type's name, and it includes actors that are created later. Building from source needs the name of the compiler:

```text
$ atto deploy canary --cohort Worker --source crew.atto --compiler atto-llvm \
    --steps 1,10,50,100 --samples 500 --step-timeout 120
```

These compilers write no manifest of the state layout. The process compares the state and message types itself when the version is staged, and refuses what does not fit. A failed receive, start or migration counts against the canary.

The process can also run the rollout itself. `atto deploy canary --steps 1,10,50,100 --samples 500 --step-timeout 120` raises the share step by step. Each step needs 500 good messages in time. A failed message, an actor that the host's health check rejects, or a step that runs out of time rolls the version back. The canary continues if the operator's command stops.

One command can change several processes (atto-deploy.rs #12). It first checks that all of them answer and run the same versions, then changes them one at a time and stops at the first failure. Running it again finishes the rest. A rollback goes to all of them at once and does not wait for one that hangs.

The processes can be on other machines: `--socket web1:/run/quotes/deploy.sock` reaches them through SSH. The operator logs in as the user that runs the process, and the control socket itself never listens on a network. If the connection breaks, the command logs in again and repeats the same operation ID, so the change still runs at most once. The test uses a real SSH server, but on one computer; it does not cover a slow or lossy network.

A canary can also run in several processes as one decision (atto-deploy.rs #17, llvm #2770). All processes run the same step. Each counts its own messages and then waits, and the command starts the next step when every process has passed. One process that rolls back takes the version back from all of them. If the command dies, every process rolls back by itself when its step runs out of time. One case remains: a process can fail while the last step is already being promoted in another. The command then reports how each process ended, and the operator decides which version to keep. The tests run up to three real processes on one computer.

A promoted version survives a restart if the host gives the endpoint a private directory (llvm #2693). Staging copies the image there, and promoting records it by SHA-256. The next process starts its actors from that image if the bytes still match. Three rules keep this safe:

- **Crash on start.** Each start is counted before any code of the image runs. After three starts that the host never reports as healthy, the built-in version runs instead.
- **Ordinary releases win.** A record made on another base build is deleted, so a normal release replaces earlier deploys.
- **No silent loss.** If the record cannot be written, the promote still happens, but its reply shows that a restart would run something else.

The test kills real processes with `SIGKILL` and restarts them. It does not cover power loss.

Not implemented yet:

- The command form in Section 1, which finds the processes from a service name, works out which actors a change affects, and signs the result. Today the operator names the source file and the sockets.
- Receipts and actor state that survive a restart. Only the promoted code does.
- The control socket on Java and .NET.
- Java Native Image.
- A test of compiled .NET actors that crash or restart during a rollout.
- Certification of any backend against the UPGRADE-01..06 conformance cases.

## 1. What `atto deploy` does

Suppose a pull request changes only the `Pricing` actor in a checkout service. Production runs 12 processes of that service, all built from commit `a91c0e2`. (This is the target design. The hashes and output are illustrative, and [Implementation status](#implementation-status-december-2026) shows the commands that exist today.)

```text
$ atto deploy pricing --service checkout --env prod --ramp 1%
build     pricing @ c42d9f0           artifact sha256:7be1…  (inventory, payment, ingress unchanged)
check     protocol pricing.v4         compatible (additive field: discount_code)
check     state schema                unchanged
check     runtime ABI 3 / control 2   compatible with base a91c0e2
sign      manifest #18 = #17 + pricing@c42d9f0 (candidate, 1%)
push      12/12 processes loaded artifact, candidate activations ready
route     epoch 18: 1% of pricing keys → c42d9f0, 99% → 3e0b7a1
```

```text
$ atto deploy status --service checkout --env prod
manifest #18   base a91c0e2   12/12 processes converged
actor       version   commit    traffic   activations
pricing     stable    3e0b7a1   99%       4,812
pricing     candidate c42d9f0    1%          51
inventory   base      a91c0e2   100%      9,330
payment     base      a91c0e2   100%      1,207

$ atto deploy promote pricing --ramp 25%     # then 100%
$ atto deploy rollback pricing               # route 100% back to 3e0b7a1
```

The steps, in order:

1. **Build.** The compiler works out which actors are affected by the change, using resolved symbols, inlining, generic instantiations and type layouts rather than the text diff. If a change to a shared helper reaches `Inventory`, then `Inventory` is part of the deploy. If the compiler cannot bound the change, the deploy is refused and an ordinary release is required.
2. **Check.** The new artifact is compared against the version it replaces and against every actor that calls it or that it calls (Section 5). A failed check stops the deploy before any running process is touched.
3. **Push.** Each process verifies the signature and digest, loads the artifact beside the current version, and starts candidate activations with no traffic.
4. **Route.** The router publishes a new routing epoch. Stateless requests are split by a hash of a stable key. Stateful actors are split by actor identity (Section 6).
5. **Promote or roll back.** Changing the traffic share is a routing change. Retiring the old version waits until nothing references its code (Section 7).

No process restarts. Connections, caches and the other actors keep running.

## 2. How other systems do it in practice

| System | Unit swapped | Where the switch happens | Versions at once | State conversion | What records "what is running" |
|---|---|---|---|---|---|
| Erlang/OTP release handler | Module | Next fully qualified call into the module | 2 per module (current, old) | `code_change/3` while the process is suspended | Release version → set of application versions; `RELEASES` file |
| Facebook Sigma (Haskell) | Whole policy shared object | New requests use new object | Old and new while requests drain | None; requests are stateless | Host binary plus loaded object version |
| Linux livepatch | Functions | Per task, when no patched function is on its stack | 1 patch in transition | None; data layout must not change | Cumulative patch replaces earlier patches |
| Orleans | Grain class (per silo build) | New activations only | Many silo builds in one cluster | None in-process; storage must stay compatible | Version attribute per grain interface |
| Cloudflare Durable Objects | Worker version | Per object, fixed for the deployment | At most 2 per gradual deployment | Migrations not allowed during gradual deploys | Deployment = versions + percentages |
| Temporal Worker Versioning | Worker deployment version | Pinned workflows never switch; auto-upgrade workflows switch | Current plus ramping | Workflow code must replay deterministically | Deployment name + build ID |
| JVM / .NET | Class loader / collectible `AssemblyLoadContext` | Application-defined | Unbounded; leaks are common | Application-defined | Application-defined |

**Erlang/OTP.** This is the closest prior art. The VM keeps at most two versions of a module. A process switches to the new version on its next fully qualified call (`Module:function`). Local calls stay in the old code, so long-running loops call `?MODULE:loop` on purpose. For a `gen_server` whose state shape changes, the release handler suspends the process with `sys:suspend`, runs its `code_change/3` callback to convert the state, then resumes it. Loading a third version purges the oldest. Any process still running purged code is killed (`brutal_purge`), or the upgrade fails (`soft_purge`). A *release* names one version of each application. An *appup* file per application lists the upgrade instructions, and a *relup* file per from→to release pair sequences them. In practice, appups are often hand-edited and are where upgrades break. The OTP-aligned guides (*Learn You Some Erlang*, Distillery's documentation) advise rolling restarts unless there is a strong reason not to. Most Erlang and Elixir teams follow that advice.

**Facebook Sigma.** Sigma runs anti-abuse policy code written in Haskell. The policy code is compiled into a shared object and loaded by a long-running host process through GHC's runtime linker, then replaced as policy changes are pushed. New requests use the new object and in-flight requests finish on the old one. The old object is freed once the garbage collector finds no references into it. Two details matter here. First, the whole policy closure is swapped as a unit, never a single function. Second, unloading only worked after GHC changes that stopped top-level values from pinning the old object (the `ghc-hotswap` sample and Simon Marlow's 2017 write-up describe this).

**Linux livepatch.** A task switches to patched code only when none of the patched functions is on its stack. Tasks that never reach that state switch at the kernel/user boundary. Only one patch can be in transition at a time. Patches can be cumulative ("atomic replace"): each new patch contains every earlier fix and replaces them, so the running kernel is base kernel plus one patch rather than an unknown stack of overlays. Forcing a stuck transition is allowed, but the kernel documentation then recommends planning a reboot.

**Orleans.** Nothing is replaced in-process. Silos built from different builds join the same cluster during a rolling upgrade. Each grain interface carries a version number. A compatibility strategy (backward-compatible by default) and a version selector decide which silo version hosts a *new* activation. Existing activations stay on their version until they deactivate.

**Cloudflare Durable Objects.** A gradual deployment splits traffic between at most two Worker versions. Each Durable Object is assigned one version for the life of the deployment, because a uniquely addressed object can only run one version at a time. Raising the percentage moves additional objects and never moves objects back. Storage-class migrations cannot be combined with a gradual deployment.

**Temporal.** Each workflow type is marked *pinned* or *auto-upgrade*. A pinned execution finishes on the build it started on, and auto-upgrade executions move to the new build. A new version can take a ramping percentage before it becomes current. A pinned workflow moves to new code by continue-as-new or by an explicit operator command.

**JVM and .NET.** JVM HotSwap (JVMTI class redefinition) only changes method bodies and is used in development, not for production releases. Production systems that load code at runtime (OSGi, application servers) use one class loader per module. A class loader is unloaded only when nothing references it, and leaked loaders are a long-standing failure mode. .NET's collectible `AssemblyLoadContext` behaves the same way. `Unload()` only starts unloading, which finishes when no thread has the context's code on its stack and no static field or GC handle points into it. .NET NativeAOT cannot load new managed assemblies at all.

## 3. Rules `atto deploy` takes from this

1. **Switch only at message boundaries.** Erlang and livepatch never rewrite a running frame. An actor between turns has no frames of its own code on any stack, which makes the turn boundary a natural safe point. Turns that are suspended in `await` either finish on the old version or are drained before the switch.
2. **At most two versions per deployment cohort.** Erlang and Cloudflare both cap it. A third deploy of the same cohort waits until one of the two existing versions has been retired (atto-spec #662).
3. **One version per stateful identity.** As with Durable Objects and Orleans, a given actor identity runs exactly one version at a time. Moving it to another version is a fenced handover (Section 6). It is never a per-message coin toss.
4. **Long-running work is pinned.** As with Temporal, durable workflows and long sagas stay on the version they started with unless their type is declared upgradeable at a defined checkpoint.
5. **The manifest is cumulative.** As with livepatch atomic replace and Erlang releases, every deploy writes a complete manifest of the process, not a delta (Section 4).
6. **The compiler generates the checks.** Hand-written appups are the weak point in Erlang upgrades. Atto derives protocol, state and ABI compatibility from types and refuses what it cannot check (Section 5).
7. **Unloading is tracked, and leaking is the fallback.** If an old artifact cannot be proven unreferenced, it stays loaded under a memory budget and the process is replaced at its next ordinary restart (Section 7).
8. **Restarts stay normal.** `atto deploy` adds a smaller release unit. Kernel upgrades, runtime upgrades, host failures and ordinary rolling releases still restart processes.

## 4. Which commits are running: base plus manifest

A process started by an ordinary release runs one commit: the **base build** (runtime, standard library and every actor at that commit). Each `atto deploy` adds or replaces **overlays**: actor types whose code comes from a different commit. The **manifest** lists, for every actor type, which artifact runs and with what traffic share:

```text
manifest #18  (parent #17, base a91c0e2, signed by deploy-bot, approved in PR #4127)
runtime     a91c0e2   sha256:19c4…   ABI 3, control protocol 2
pricing     3e0b7a1   sha256:52aa…   stable     99%   (from manifest #15)
pricing     c42d9f0   sha256:7be1…   candidate   1%
inventory   a91c0e2   (base)
payment     a91c0e2   (base)
ingress     a91c0e2   (base)
composition-id sha256:e0f3…   (hash of the canonical manifest)
```

The model follows these rules:

- **Every deploy writes a full manifest.** Manifest #18 is #17 with one line changed, and it states every entry. Reading one manifest tells you everything a process runs, without replaying a history of deltas. This is how Erlang releases and cumulative livepatches work.
- **Concurrent deploys are serialized.** A deploy names the manifest it starts from (`parent #17`), and the registry accepts it only if #17 is still the latest. Two people deploying different actors at the same moment cannot silently overwrite each other; the second rebases and is checked again.
- **Restarted and new processes match their siblings.** A process that crashes or scales out starts from the base build and applies the current manifest. It does not start from the latest `main`, which may contain changes that have not been deployed.
- **Overlays are folded back regularly.** The next ordinary release of the service picks a commit containing all promoted overlays as the new base, and the manifest returns to "everything at base". This keeps the number of commits in one process small. It also means a crash dump usually needs only the base symbols plus a few overlay symbol files.
- **Desired and observed state are recorded separately.** The registry stores the desired manifest. Each process reports the manifest it has actually applied, its boot ID and its loaded artifact digests. `atto deploy status` shows both, and a deploy is complete only when every process reports the new composition ID.

A Git commit identifies source. An artifact digest identifies the bytes that were built from it with a particular toolchain. The manifest records both, so "which commit is pricing running in process 7?" and "which bytes is it executing?" each have one answer.

## 5. What is checked before anything loads

The artifact contains its own interface description: message protocols provided and used, state schema, runtime ABI version, supervisor control protocol version, required capabilities and dependency digests. The deploy checker compares that description with the manifest it would join.

| Check | Passes when | Otherwise |
|---|---|---|
| Runtime ABI | Artifact ABI equals the base runtime ABI | Ordinary release (new process) |
| Messages it receives | Every message an existing caller can send is still accepted with the same meaning; new fields are optional with defaults | Refused, or deploy the callers first |
| Messages it sends | Every message the new version sends is accepted by the version of the receiver in the manifest | Refused, or deploy the receiver first |
| State schema | Unchanged, or the compiler can derive the migration: fields kept with the same name and type, new fields with declared initializers. Renamed, retyped or removed fields need an explicit handler | Refused. A layout change with no reverse migrator is promote-all or abort-before-routing (`ROLLBACK_UNAVAILABLE`) |
| Shared types | Any type that crosses the actor boundary has the same layout digest on both sides; otherwise it is copied through the message codec | Refused |
| Supervisor control protocol | Child and supervisor share a control protocol version | Refused, or deploy the supervisor first |
| Capabilities and FFI | No new capability or native library beyond the policy; no FFI library change | Refused, or ordinary release |

Both directions are checked, because the old and new versions run side by side and call each other during the rollout. A change that needs both a caller and a callee to change is shipped in two deploys (expand, then contract) or as a group deploy that checks both artifacts together.

These checks are structural. They cannot see a change from cents to dollars, different rounding, or a retryable error becoming a permanent one. Only the canary, contract tests and review catch those. The checker proves that the versions can exchange messages; it does not prove that they agree on what the messages mean.

## 6. Routing, handover and rollback

**Stateless actors.** The router hashes a stable key (tenant, session or request key) with a per-rollout salt into 10,000 buckets (`splitmix64(key ^ salt) mod 10000`, in the shared vectors) and sends buckets below the threshold to the candidate. A 1% ramp is 1% of keys. Traffic volume per key varies, so the router reports the request share it actually measured, per version. Changing the threshold publishes a new routing epoch, and rollback is the same operation with the threshold at 0.

**Stateful actors.** A ramp assigns actor *identities* to the candidate, and an identity stays assigned while the ramp only increases (the Durable Objects rule). Moving one identity from version A to version B is a handover:

1. Stop admitting new messages to the A activation. Messages queue at the router within a quota; past the quota they are rejected with a retryable error.
2. Let the current turn finish. Drain or cancel suspended turns by a deadline. Cancel the activation's timers and subscriptions and re-register them for B.
3. Persist A's state, then run `migrate` if the schema changed.
4. Start the B activation with a new generation number and a new storage fencing token. Any write the A generation attempts after this point is rejected by storage.
5. Point the identity at B and release the queued messages.

Rolling a stateful identity back is the same handover in the other direction. It needs B's state to be readable by A, which is why the state check above requires it for the whole rollback window.

**Things a rollback cannot undo.** If the candidate charged a card, sent an email, or wrote an event that the old version cannot read, routing back does not reverse it. Atto's guidance is to keep effects behind an outbox with idempotency keys, to keep schemas readable by both versions until the deploy is promoted, and to fix forward when rollback is unsafe.

**Promotion gates.** `atto deploy promote` refuses to raise a ramp until the candidate has met a minimum sample size and duration. Its error rate, latency, timeouts and domain checks must also be no worse than the stable version on the same traffic. A 1% canary cannot rule out rare failures, and it can still exhaust a resource that all actors share. Candidates therefore get their own CPU and memory budget inside the process.

## 7. Retiring old code

An old artifact can be unloaded only when the process holds nothing that points into it. That means no activations, no suspended turns, no closures or callbacks registered with timers or I/O, no values whose destructors live in its code, and no interned strings or static data still in use. Every system that tries this finds leaks in the last two categories: GHC needed runtime changes, the JVM has class-loader leaks, and .NET unloading is blocked by any surviving static or GC handle.

`atto deploy` therefore tags each heap object, callback registration and suspended turn with the artifact that created it, and counts references per artifact. When the count reaches zero after promotion and the rollback window has closed, the artifact is unloaded. If the count does not reach zero by a deadline, the artifact stays loaded, `atto deploy status` reports it as *retained*, and it is released at the process's next ordinary restart. A process that exceeds its retained-code budget is flagged for replacement.

## 8. Debugging a process that runs several commits

Every trace span and log record includes the artifact digest and activation generation of the code that produced it. Metrics are labelled with the actor type and the version role (`stable`, `candidate`, `base`), never with actor IDs or full commit lists, so label cardinality stays bounded. Crash dumps record the loaded-artifact list so symbols can be fetched per digest. Operators can then answer these questions directly from the manifest and traces:

- Which code produced this error: the new pricing artifact or the unchanged inventory code?
- Which version owns customer 8812's cart right now, and since which generation?
- Which processes have not applied manifest #18, and why?
- Is the rollback target still loaded, and is it compatible with the current state schema?

## 9. Backend support

Each Atto backend uses a different loading mechanism, and not all of them can support `atto deploy`. The table shows the mechanism; [Implementation status](#implementation-status-december-2026) shows what works today. Loading at runtime is limited to trusted actor images compiled ahead of time (spec chapter 27). There is no JIT or interpreter fallback, and tenant code is never loaded into the host process.

| Backend | Expected mechanism | Main constraint |
|---|---|---|
| Java (JVM) | One class loader per artifact | Unloading depends on the loader becoming unreachable |
| .NET (JIT) | One collectible `AssemblyLoadContext` per artifact | Unloading is cooperative and easily blocked |
| .NET NativeAOT | A native library built from the actor's source, loaded only when its SHA-256 matches (net #1369), or a switch between versions linked into the binary (net #1276, tested in #1354) | Linux and macOS only, and not for general actors, whose images need the JIT (net #1383). No operator command loads an image yet. The garbage collector unloads it once nothing refers to it |
| LLVM (native) | `dlopen` of a position-independent artifact with private symbols, only after its SHA-256 matches the expected digest (llvm #2664) | Unsafe to `dlclose` while a lease or frame references its code; retained by default |
| Wasm | New module instance with explicit imports | Easiest isolation; memory is per instance, so state crossing instances is copied |
| Static embedded / hard real-time | Not supported | No dynamic code loading; ship prelinked alternatives or reflash |

On any backend, `atto deploy` refuses to deploy and requires an ordinary release when the change touches the runtime or its ABI, the supervisor tree structure, an FFI or native library, or the process's security boundary. Untrusted native code is not isolated by being placed in an actor; it needs a process or sandbox boundary.

## 10. What will show this works

Each backend that claims `atto deploy` support should provide recorded evidence for:

- **Process continuity.** PID and boot ID are unchanged, connections survive, and the throughput and p99 latency of actors that were not deployed are unchanged.
- **Speed.** Time from merge to candidate ready, from promote to 100%, and from rollback to 0%, compared with a rolling restart of the same service.
- **Correctness under failure.** Crashes injected at each handover step, a controller lost mid-deploy, concurrent deploys, stale-generation writes, incompatible schema changes, irreversible effects, and a process restarted from base plus manifest.
- **Memory.** Code and heap growth across repeated deploys, and confirmation that retired artifacts are actually unloaded or reported as retained.

Each result should record the exact source commit, artifact digests, manifest composition ID, toolchain and target. The single-process gates for LLVM, Java and .NET are functional tests: they check correctness under injected failures, not speed or memory. None of the measurements above exist yet.

## Candidate deployment receipt and promotion invariants

A base-plus-manifest deployment needs an unambiguous record of both desired and observed state. For each host, bind the base executable digest, actor artifact digest, interface and schema identities, dependency closure, current routing generation, activation epoch and applicable approval evidence. A successful staging result is not evidence of activation. A desired routing percentage is not a measurement of actual offered or completed traffic.

Consider a rollout of an actor artifact from generation 12 to 13. A host acknowledges staging, then disconnects before acknowledging activation. The controller must classify its observed state as uncertain and reconcile it, rather than count it as serving generation 13. If another deployment supersedes the plan, delayed commands from the older desired-state generation must be rejected at the relevant control boundary. A rollback after durable authority changes requires a new compatible epoch; traffic redirection alone cannot undo irreversible new-version effects.

A candidate receipt should distinguish verified artifact, staged, ready, activated, retired and physically reclaimed. The latter requires proof of no remaining executable leases, frames, foreign callbacks or other dependent resources. A completed routing cutover is not a safe-unload witness.

Propose a model with two hosts, two deployment intents, two code generations and delayed observations. Assert exact artifact identity, monotonic authority, no stale promotion and no access to reclaimed code. Mutations should replace a digest after approval, treat an absent observation as success, or unload on route removal. Validate actual concurrent guest execution and platform-specific retirement separately, including a profile that cannot dynamically load code. The operation receipts on LLVM, Java and .NET (status codes 11 `OPERATION_CONFLICT`, 12 `RECEIPT_EXPIRED` and 13 `OUTCOME_UNKNOWN`) cover the lost-reply case inside one process. They are held in memory, so a model that includes host restarts is still needed.

See [Paper 43](43-rolling-upgrades.html), [Paper 35](35-translation-validation.html) and [Paper 37](37-platform-engineering.html).

## Related papers and references

- [Paper 08 — Durable Actors, Supervision, and Hot Upgrades](08-durable-actors-and-hot-upgrades.html) (generation fencing and the handover protocol)
- [Paper 38 — Actor-Level Deployment, Scaling and Orchestration](38-actor-orchestration.html)
- [Paper 39 — In-Process Observability and Actor-Level Telemetry](39-actor-observability.html)
- [Paper 43 — Zero-Downtime Deployments and Rolling Actor Upgrades](43-rolling-upgrades.html)
- [Paper 48 — Incremental Compilation and Intelligent Build Systems](48-incremental-compilation.html) (affected-closure computation)
- Erlang/OTP: [Release Handling](https://www.erlang.org/doc/system/release_handling.html), [Appup Cookbook](https://www.erlang.org/doc/system/appup_cookbook.html), [Learn You Some Erlang: Relups](https://learnyousomeerlang.com/relups), [Distillery: Upgrades and Downgrades](https://hexdocs.pm/distillery/1.5.0/upgrades-and-downgrades.html)
- Facebook Sigma: [ghc-hotswap](https://github.com/fbsamples/ghc-hotswap), [Simon Marlow, “Hotswapping Haskell” (2017)](https://simonmar.github.io/posts/2017-10-17-hotswapping-haskell.html)
- [Linux kernel livepatch documentation](https://docs.kernel.org/livepatch/livepatch.html)
- Orleans: [Grain interface versioning](https://learn.microsoft.com/dotnet/orleans/grains/grain-versioning/grain-versioning), [Version selector strategy](https://learn.microsoft.com/dotnet/orleans/grains/grain-versioning/version-selector-strategy)
- Cloudflare: [Gradual deployments](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/), [Gradual deployments with Durable Objects](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/with-durable-objects/)
- Temporal: [Worker Versioning](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning)
- .NET: [Assembly unloadability](https://learn.microsoft.com/dotnet/standard/assembly/unloadability)
- [AttoLang specification](https://github.com/atto-lang/atto-spec), [platform conformance](https://github.com/atto-lang/atto-platform-conformance), [editorial evidence policy](README.html) and [publication status](STATUS.html)

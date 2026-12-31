# Proposal: AttoAssembly tenant profile v1

**Status: PROPOSED (2026-12-31).** Target contract only. No backend implements it and it certifies nothing. AttoAssembly v3 must not run untrusted code.

This builds on the [linear memory proposal](attoassembly-linear-memory.md), [TenantVM terminology](../spec/tenant-vm-terminology.md), [chapter 18](../spec/18-runtime-guarantees.md) and [chapter 27](../spec/27-actor-heaps-stacks-and-hot-upgrade.md). It applies to the existing TenantVm runtime and does not define another one. Memory layout and access lowering are in the [v4 memory profile](https://github.com/atto-lang/atto-assembly/blob/main/spec/v4-memory.md).

## Motivation

Server-side tenants need a guest format that a host can validate, compile ahead of time and confine within a shared process. Validated Wasm fills that role now. AttoAssembly is intended as a native alternative that also carries Atto ownership, actor regions and capabilities. Browsers continue to use Wasm.

## Owner decisions (2026-12-31)

1. AttoAssembly is the intended backend alternative to Wasm for TenantVMs. Browser targets stay on Wasm.
2. Hostile tenants share one OS process.
3. Moving a suspicious tenant to its own process is permitted as an exception. It is deferred and is not part of this profile.
4. An untrusted tenant's actors run in parallel with each other and, unless declared `serial`, with themselves. `serial` is the tenant's choice, never a confinement measure imposed by the host.

## Threat model

The attacker controls a tenant's source, its AttoAssembly module and all of its inputs. The attacker may run many actors in parallel.

**Assume a precise clock.** Two parallel turns can build one by having the first count while the second measures. Withholding or coarsening clock APIs is still worthwhile, but no guarantee may depend on it. This differs from hosts that forbid guest concurrency partly to deny such timers.

Trusted: the validator, the AOT compiler, the host runtime and the operating system. A bug in any of them can expose every tenant.

## Requirements

| ID | Requirement |
| --- | --- |
| ATP-01 | A tenant supplies a module, never native code. The host validates it and compiles it with its own compiler. The artifact is bound to the module digest, compiler version, target and policy |
| ATP-02 | Each tenant has its own guarded window, and each actor incarnation its own region inside it. No guest instruction can name memory outside the region of the actor it runs for |
| ATP-03 | Every guest memory access is bounds checked and also masked, so a mispredicted check stays inside the region |
| ATP-04 | Function table and capability indexes are masked in the same way. A mispredicted index reaches only a valid entry of the same signature |
| ATP-05 | Data races inside a region cannot affect the host. Host calls copy guest arguments once and validate the copy |
| ATP-06 | Guest code contains no indirect branch or return whose predicted target another tenant can choose, or the residual risk is recorded for that CPU |
| ATP-07 | Hostile tenants do not run at the same time on sibling threads of one physical core, unless sibling threads are disabled |
| ATP-08 | CPU, memory, stack, mailbox and host-call budgets apply per actor and per tenant. The host can stop a running guest within a bounded time |
| ATP-09 | A trap ends one invocation, leaves other tenants running, and never relies on a process signal reaching guest code |
| ATP-10 | Host calls go through capabilities bound to the tenant generation. Nothing is available by default |
| ATP-11 | Long-lived host secrets are kept out of the process that runs tenants |

ATP-06 has no settled mechanism. A predictor barrier normally accompanies a switch between processes, so a shared-process design should not assume one is available between tenants. Candidates are avoiding indirect branches in guest code, hardware control-flow protection, and the block-level hardening described in [Swivel](https://www.usenix.org/conference/usenixsecurity21/presentation/narayan). Measure them before choosing.

## What this does not promise

No complete defense against speculative execution attacks is known. This profile confines guest memory access under misprediction. It does not remove cache, predictor or contention channels, and it does not cover speculation inside host code that handles tenant data.

## Relation to existing rules

- Source syntax, typing, ownership and the formatter are unchanged.
- The default concurrent actor and the `serial` modifier keep their meaning from [chapter 22](../spec/22-concurrency-and-shared-ownership.md).
- Until this profile is qualified, untrusted guests use validated Wasm. A host asked to run an untrusted AttoAssembly module returns `UNSUPPORTED` or `DENIED`.

## Existing contracts to reconcile

This proposal does not change atto-platform-conformance. Its `tenant-isolation-v2` contract differs in three places, and each needs a decision there before this profile can be qualified:

1. It admits only validated Wasm and Truffle in a Graal isolate as untrusted guest code. AttoAssembly is on neither list.
2. It says "no actor reentrancy". Owner decision 4 and [chapter 22](../spec/22-concurrency-and-shared-ownership.md) make ordinary actors concurrent. The TenantVm runtime also runs one turn at a time per actor today.
3. It lists speculative and timing side channels as an accepted risk. ATP-03 to ATP-07 would narrow that.

## Negative cases

A conforming host rejects or traps each of these without disturbing another tenant:

- an offset past the committed limit, including offsets that wrap;
- a forged, stale or foreign capability handle;
- a module or artifact whose digest, compiler version, target or policy does not match;
- two turns of one actor racing on an offset between its check and its use;
- a host-call buffer changed by a second turn during the call;
- a turn that never yields, and a tenant that spins on every carrier it may use.

## Test plan

1. Run every negative case with two tenants, each with several parallel actors, on both the Cranelift and LLVM backends.
2. Inspect emitted machine code for a mask on every access. A test on compiler IR alone does not count.
3. Run Spectre variant 1 and variant 2 proofs of concept between tenants, with a parallel counting actor as the clock, on each supported CPU family. Record leakage rates.
4. Repeat each attack with its mitigation removed. An attack that also fails without the mitigation is not evidence for it.
5. Record exact revisions, CPU model and microcode with each result.

# v4 tenant memory

Status: PARTLY IMPLEMENTED. The Cranelift backend implements regions of 256 bytes to 1 MiB with four-byte accesses, for [v4 modules](v4-tenant.md) and for v3 programs embedded in TenantVm. Static displacements, other widths and atomics are proposals. v0–v3 are unchanged. The tenant security contract is the [AttoAssembly tenant profile](https://github.com/atto-lang/atto-spec/blob/main/proposals/attoassembly-tenant-profile-v1.md) in atto-spec. This document covers memory layout, access lowering and traps.

## Host runtime

v4 runs in the existing TenantVm runtime in [atto-source.llvm](https://github.com/atto-lang/atto-source.llvm/blob/main/src/main/cpp/oreslang/runtime/TenantVm.hpp). It does not define a second one. That runtime already provides, per tenant, a private 4 GiB window, more than 8 GiB of guard, quotas, parallel turns across actors, and termination of a running guest.

Its [guest ABI](https://github.com/atto-lang/atto-source.llvm/blob/main/src/main/cpp/oreslang/runtime/TenantVmGuestAbi.h) states an addressing rule and says that it does not enforce it. Enforcing it is the job of AttoAssembly: the validator admits only offsets, and the compiler emits only confined accesses.

The Cranelift backend compiles v3 and v4 programs to that ABI. A program's memory is part of its actor's state region and persists between turns. v3 programs get 256 bytes.

## Regions

Each actor incarnation owns one region inside its tenant's window.

| Property | Rule |
| --- | --- |
| Size | A power of two, at least 256 bytes, fixed when the actor is admitted |
| Placement | Chosen by the host. The guest never sees the base |
| Padding | Room after the region for one masked access that starts at its last byte |
| Commit | By the host, under the tenant quota |
| Contents | Zero at first use and after reuse |

The window bounds all of a tenant's actors together to 4 GiB. [Chapter 27](https://github.com/atto-lang/atto-spec/blob/main/spec/27-actor-heaps-stacks-and-hot-upgrade.md) allows each actor up to 4 GiB, so tenants that need more than one window remain an open question.

Two layers follow from this layout. The window and guard confine every access to the tenant, because a 32-bit base plus a 32-bit offset cannot leave them. The check and mask confine it to the actor.

## Access lowering

An access has a dynamic `u32` offset `o`, a static displacement `c` below 4,096, and a width `w` of 1, 2, 4, 8 or 16 bytes.

```text
end      = zext64(o) + c + w
if end > size: trap 3
address  = cage + region + (zext64(o) & (size - 1)) + c
```

1. The check gives the defined trap. The mask gives confinement when the check is mispredicted. Neither replaces the other.
2. The mask must appear in machine code for every access. A backend must stop its optimizer from using the check to remove the mask. LLVM does remove it unless the offset is made opaque after the branch.
3. The masked value stays in a register from mask to access. It is not spilled and reloaded.
4. A backend may use guard faults instead of the explicit check only where it can prove the same trap and the same confinement.

[`mask.smt2`](https://github.com/atto-lang/atto-assembly-verification/blob/main/smt/mask.smt2) checks the arithmetic: a masked access stays inside the region plus guard for every offset, and masking never changes an address that passes the check.

## Parallel access

An ordinary actor may run turns in parallel with itself, so two carriers may access one region at once. TenantVm does not do this yet: it runs different actors in parallel, and one turn at a time per actor. These rules apply once it does. The Atto compiler prevents conflicting access with `critical-read` and `critical-write`. The validator cannot assume that, because a hostile module need not come from the Atto compiler. Races must therefore be harmless to the host:

- A racing load returns some mix of bytes stored in that region. It is never undefined behavior.
- Each guest load executes once and its value is then fixed. A backend must not reload an offset between check and access. LLVM lowering cannot use plain non-atomic loads and stores for this memory, because a race on them yields an undefined value.
- Host calls copy arguments out of guest memory once, then validate the copy.
- Atomic operations require natural alignment and trap otherwise. Their orderings follow the Atto memory model.

Regions are never shared between actors. Messages between actors are copied by the host.

## Tables and handles

Function tables and capability handles use the same rule: power-of-two size, checked index, then masked index. Every unused slot holds an entry that traps. There is one table per signature, so a mispredicted index still reaches a function of the right type.

## Traps

Existing status values keep their meaning. The TenantVm embedding returns the negated status, and uses 4 for input that is not four bytes and 5 for no room to reply. Proposed additions:

| Status | Meaning |
| --- | --- |
| 6 | Misaligned atomic access |
| 7 | Invalid table index or capability handle. Implemented for actor slots |

The runtime interrupts the carrier to enforce deadlines and kills, so compiled code needs no polling. A turn can therefore end between any two instructions. State that must survive needs a commit that a kill cannot tear.

## Still open

- Wire encoding for displacements and wider types.
- The atomic instruction set.
- Input longer than one word, and host calls to allocate and free.
- Parallel turns of one actor in TenantVm.
- Whether a trapped turn rolls back its stores. Today they remain.
- Measured cost of the mask against guard-fault checking on x86-64 and ARM64.

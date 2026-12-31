# Experimental v4 tenant modules

v4 is v3 plus a declared memory size, loops and actor calls. It runs only inside a tenant VM. All tenant VMs share the one Atto OS process, so the rules below are what separates tenants, not a process boundary. The profile is provisional: AttoAssembly is not yet an approved format for untrusted code. The [tenant profile](https://github.com/atto-lang/atto-spec/blob/main/proposals/attoassembly-tenant-profile-v1.md) lists what is still missing.

The [validator](https://github.com/atto-lang/atto-assembly-validator.rs) and the [Cranelift backend](https://github.com/atto-lang/atto-assembly-aot.cranelift) implement it. The LLVM backend does not.

## Wire format

Everything not mentioned here is as in [v3](v3-structured.md), including the 4,096-step limit on the size of an expanded function. Opcodes are hexadecimal.

The version byte is 04. One byte follows it, before the function count: the base-2 logarithm of the memory size, 08 to 14 (256 bytes to 1 MiB).

The effect byte of a function is 00 for none or 01 for actor calls. A function that calls another with effect 01 must declare 01.

| Opcode | Effect |
| --- | --- |
| 27 | Start a loop. The stack must be empty |
| 28 | Pop the sole condition. Nonzero leaves the innermost loop, from any depth of conditionals and repeats inside it |
| 25 | Also ends a loop, with an empty stack, and goes back to its start |
| 40 k | Pop a slot. Start an actor of kind k and keep its reference in that slot. Push 1, or 0 if the host refuses |
| 41 | Pop a value, then a slot. Send the value as four little-endian bytes. Push 1, or 0 if it was not accepted |
| 42 | Pop a slot. Ask that actor to stop once its queued messages are done. Push 1, or 0 if it was not accepted |

A loop must contain at least one 28. It may still run forever, so a host must be able to interrupt a turn. TenantVm does this at the turn deadline and when a tenant is killed. A compiler must refuse v4 for any target that cannot. Loop markers and 28 cost one step each; iterations at run time are not counted.

## Actor slots

Each actor has 16 slots, empty at first and after a restart. A slot persists between turns and is private to its actor. The host stores the references outside guest memory. A guest can therefore name only actors that it started, and cannot read, write or forge a reference.

- A slot number of 16 or more traps with status 7. The number is also masked before use.
- 41 and 42 on an empty slot push 0.
- A successful 40 replaces what the slot held. The earlier actor keeps running, still under the tenant's quota. A refused 40 leaves the slot unchanged.
- 42 leaves the reference in the slot. Later sends to the stopped actor push 0.

Kinds number the programs of one tenant module. The validator sees one program, so the compiler must refuse a kind that the module does not have.

An actor cannot yet send to the actor that started it, receive a reference in a message, or read the reply of an actor that it sent to.

## Turns

Each turn receives four bytes, placed at offset 0 before the program runs, and replies with the four-byte result. Memory persists between turns of one actor. Offsets above the memory size minus 4 trap with status 3. [Memory rules](v4-memory.md) cover layout, masking and traps. Stores and actor calls made before a trap are not undone.

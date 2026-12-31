# Forge direct scalar closure allocation observation
A narrow Linux x86_64 test for public Forge candidate #504 and shared leading-lambda fixtures.
Use the actual forge_scalar CLI, compile emitted C++ into an independent object with only main renamed,
then link an observer of direct C allocation and ordinary/aligned C++ new/new[] symbol calls.
Measure during the guest entry, not compiler startup or link/JIT infrastructure. Verify six exact fixture blobs,
guest result 42, both GCC/Clang at O0/O2. The positive mutation control must report two calls and fail
when zero is expected. Unresolved symbols are logged; known unobserved direct allocation families rejected.
No claim that all process allocations, libc internals, indirect/custom allocator calls, or OS allocations are
interposed. No claim of physical stack frame size or heap elimination for dynamic, escaping, suspended or
actor-persistent closures. Allocation count is not storage placement proof: require separate generated IR,
stack/arena telemetry and lifetime checks for full certification. No sanitizer in this observer run;
sanitizer and native AOT/architecture parity are separate gates.

## LLVM and Cranelift native object routes

The two companion scripts use the same observer and positive controls; the harness argument is the absolute tests directory. They require the exact shared manifest and per-fixture hashes and verify empty undefined-symbol tables on emitted guest objects. LLVM checks the emitted i32 main signature, compiles at O0/O2, renames only the exported main symbol with objcopy, and links with GCC/Clang. Cranelift checks the real scalar entry ABI and links emitted native objects with GCC/Clang. Both preserve semantic rejection tests. Prior carrier receipts: LLVM 24 linked guests, 8 denials and 2 controls (run 47200455912 job 144590321453); Cranelift 12 linked guests, 8 denials and 2 controls (run 47197545005 job 144579746683). All observed direct allocation calls were zero. The persisted scripts adapt only harness filenames and need fresh exact-file execution. No whole-process, physical stack or escaping-closure claim.

# Heap32 exclusive endpoint geometry (candidate)

The existing StackHeap32PlacementV2 model allows capacity 2^32. A uint32 object offset can represent starts, but cannot represent the exclusive endpoint 2^32. This candidate uses 33-bit mathematical cursor, size and capacity; implementations may use checked uint64 arithmetic, or another independently proved representation. Eight-byte alignment is a restricted geometry profile, not a universal alignment policy. Offset zero is not reserved by this model; a backend-specific null encoding or reserved prefix needs separate correspondence.

Local Z3 4.13.3.0 execution of model blob fc9276480a454ace01e02a1b777ad46f6a7d7fc4: eight UNSAT counterexample checks followed by five SAT controls. The full-span and last-aligned-region witnesses preserve the abstract 2^32 endpoint. Truncation to 32 bits loses it. This does not establish an actual 4 GiB allocation, backing memory validity, ownership, epoch, pins, loans, null semantics, reuse, stack escape analysis, continuation storage, concurrency, or zero-GC execution. The model proves guarded arithmetic geometry only.

Backend correspondence: Java, Rust, LLVM, Forge, Cranelift, Wasm, .NET and JS must independently report actual offset/size/cursor representations, maximum physical capacity, header and alignment rules, and execute boundary and failure-atomicity tests against real allocator code. A smaller heap cap is not automatically a failure; declare it explicitly. Do not infer backend parity from this shared reference. No production compiler changes.

Run: z3 formal/Heap32FullEndpoint.smt2

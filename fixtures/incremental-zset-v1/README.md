# Incremental ZSet compiled-guest candidates v1

Status: **CANDIDATE_NOT_EXECUTED** (AI: OpenAI ChatGPT GPT-6.2 Sol).
These two Atto programs are a source corpus, not a compiler, host-model
test, generated receipt, or proof of zero-GC. They call the actual portable
library units from the immutable common-source revision in `manifest.json`.

- `weights-smoke.atto`: 42 checked Option-returning arithmetic cases and
  three presence checks, including signed-i64 endpoints and simultaneous
  join input updates.
- `batch-smoke.atto`: all 26 directed batch vectors and all three generated
  boundaries from the pinned batch contract. Check precise Result variant,
  value/error message and both complete inputs after the call.

Each program returns 42 only if all checks pass. An exit/returned value
listed in the manifest identifies the first failed case; traps, compile
errors, timeouts, missing artifacts and unexpected results are failures,
not passes. These source-level runtime rejection cases are not compile-time
denial fixtures.

## Backend integration

1. Use authorized local source checkouts. Verify the compiler, common-source
   and conformance commit/tree identities; verify both imported module blobs
   and both fixture blobs against the manifest. The two library units must
   remain byte-identical and retain their relative stdlib paths. Stage the
   fixtures at the root of a separate scratch import tree containing those
   paths, or use the compiler's reviewed exact-source import resolver. Do not
   paste/fork the implementation into a fixture or silently substitute a
   builtin. If the backend cannot resolve that import, record a blocker.
2. Compile each fixture with the backend's actual AOT command and execute
   its emitted artifact using the normal platform execution ABI. Record
   actual compiler/linker and guest invocations, artifact hash, source
   identities, observed return value, and nonzero executed case count.
   Bind the fixture's failure-code table to the observation. No interpreted
   guest, synthetic stdout, or source-only parse pass satisfies this gate.
3. Run a negative control per fixture (e.g. deliberately change an expected
   value in a separate, explicitly marked control copy and observe its
   non-42 return); it cannot substitute for unmodified fixture execution.
4. Separately record ownership and allocation receipts for successful,
   overflowing and budget-rejected batches, including late failure and
   scope-exit cleanup. Logical key limits are not allocator-byte budgets,
   and the fixtures do not prove physical deallocation or guest zero-GC.

Initial candidates: Rust/Cranelift/LLVM or another supported AOT compiler
with module imports, signed i64, Option/Result and owned Array support.
The scalar fixture is deliberately separate so collection or borrow
limitations cannot falsely mask scalar arithmetic progress. The batch
fixture exercises the existing candidate Array.get/size/add syntax; any
difference between compiler collection implementations and the normative
safe-access API must be reconciled, not hidden by adapting only the fixture.
No backend is currently qualified by this corpus.

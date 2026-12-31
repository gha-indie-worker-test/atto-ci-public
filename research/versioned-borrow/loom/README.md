# Weak-memory publication research
This is a bounded Loom atomic model, separate from the sequentially consistent reference (#1528). A single writer and reader, two slots, two publications, two CAS attempts per operation. Generation and pins occupy one atomic word; the reader must acquire a pin on the current generation before touching the slot. A writer may prepare only an unpinned inactive slot, and publishes using release semantics. The reader's acquire observes the payload; its release decrement orders retirement before reuse. Checked reads span an explicit scheduling point. Test-only controls remove the pin, move publication before payload, and remove release ordering. Each must reach the named snapshot assertion rather than a generic panic. A separate deterministic execution reaches both publications and a successful read. The pinned lock is derived from public atto-source.rs #1573, with only the local package name changed.
This model covers neither arbitrary readers/writers nor cancellation, unbounded generations, allocator access, target assembly, liveness, or production refinement. Ordinary borrowing semantics are unchanged. No claim is made until the actual Loom run passes.

## Two-reader extension
The additional bounded model has two independent reader threads and one writer, one CAS attempt per operation, preemption bound = 3, two publications, and cancellation notification by the writer to one reader. A cancellation request does not retire a pin before the reader's final access. A nonconcurrent positive witness holds two simultaneous pins and proves that retiring just one does not permit reuse. Two named mutation controls allow reuse with one pin or release the canceled reader's pin before last access. Neither is a production cancellation API, and there is no liveness or unbounded-reader proof.

The multi-reader Loom Builder explicitly uses `preemption_bound = Some(3)` to keep the three-thread (writer + two readers) search finite. Results therefore cover the configured three-preemption bound, not every possible unbounded schedule. The five single-reader baseline tests retain their original model configuration.

## Multiwriter and bounded-reader follow-up

The current model additionally covers:
- two writers racing to stage updates; the writer admission gate must prevent a stale staged payload from being published as a later generation;
- three readers acquiring the same active slot and releasing their packed pin count;
- fail-closed four-bit reader pin saturation (15 readers per slot);
- fail-closed generation saturation;
- mutants for missing writer admission, missing reader pin, early payload publication, and relaxed generation publication.

The writer stages a candidate payload from the active generation before entering its bounded publication loop. This makes the missing-writer-gate mutant observable: two writers can stage the same next payload, and the second may publish it for the following generation, violating the generation/payload identity assertion.

This remains a small finite Loom model. It does not prove arbitrary writer counts, fairness, cancellation, guard/container lifetime, dynamic logs, or refinement to the C++/Java host prototypes. Actual cargo test --locked execution on the exact commit is required before treating this model as passed.


## Important distinction from the per-reader-token C++ host prototype

This Loom package models a different synchronization layout: generation and both slot pin counts are packed into one atomic word, with a separate writer admission flag. Reader claim, generation validation, and writer publication/reuse all modify or compare the same packed state word. The separate-counter acquire/release stale-read litmus in the parent research package models a different layout and must not be treated as a counterexample to this packed-word protocol. Conversely, passing this packed-word Loom model does not prove the separate per-reader-token prototype's memory-order correctness.

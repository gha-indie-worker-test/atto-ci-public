# Selection observer abandonment — conditional lifecycle model

Status: **PROPOSED / HOST_ONLY**; this document does not choose the language's cancellation ABI. It refines the serialized completion-only abstraction in [chapter 06](../spec/06-async-and-scheduling.md) for one possible post-commit routing profile.

- Before commit, an abandoned attached observer cancels the registration without consuming a channel or executing an arm.
- After commit, abandonment does not undo the winner. In this conditional profile the selected producer runs to settlement on its authorized lane; no abandoned caller is resumed.
- A successful unused owned result retains one destruction obligation. A failed result is routed to the attached observer, or to supervision if no observer remains. An intentionally detached selection never resumes the initiating frame.
- Logical settlement and physical retirement are separate. Rearm requires both terminal disposition and physical retirement. An event carrying an old generation is inert.

The [finite executable model](../tests/select-observer-abandonment-v1.test.mjs) exhausts two modes, two generations, two competing offers and eight events. The initial sandbox execution reached 116 distinct states and 1,856 transitions with no invariant violation. Seven deliberately defective alternatives produced counterexamples: double commit, rollback, skipped drop, swallowed fault, waking an abandoned caller, early rearm and ignored generation.

The model assumes serialized transitions, reliable terminal delivery, nonthrowing abstract drop and an authenticated generation bit. It does not prove production cancellation races, actual destructor ordering, supervisor delivery durability, memory ordering, actor STOP, fairness, liveness or compiler refinement. A runtime that instead cancels the selected body after commit must prove its own cleanup and checked failure disposition; it must still preserve committed ownership and exactly-once retirement.

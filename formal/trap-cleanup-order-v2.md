# Bounded trap cleanup sequencing model

Executed model: {"cases":192,"mutations_detected":7,"guest_executions":0,"assumption":"cleanup arbitration provided; one completed cleanup boundary"}.

Checks operand evaluation exactly once, cleanup exactly once, normalization strictly after cleanup, absence allocation only on the selected normal None outcome, original error identity, and terminal bypass. Seven deliberate mutants exercise each property. The model accepts the language's cleanup arbitration result as an input for competing exceptional outcomes; it does NOT choose or prove the underlying unwind precedence or cancellation algorithm. One completed cleanup boundary is modeled, not arbitrary defer stacks, cleanup suspension, ownership, actual allocator behavior or production compiler refinement. This is a reference-model result, zero guest executions.

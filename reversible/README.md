# Reversible serial counter experiment

Run `sh reversible/test.sh` with Rust 2021 support and Z3 on PATH.

The fixture uses proposed syntax. A restricted frontend recognizes a fixed actor
envelope and up to 64 wrapping additions, subtractions or XORs with one
immutable message. It reverses instruction order and emits the inverse of
each operation. An overwrite loses the old state and requires a journal.
Effects, suspensions and unknown instructions fail closed.

The first generated line is a bounded witness. A separately compiled checker
pins the reviewed source and its AX trace, checks adjacent cancellation against
the reversed trace and matches both Rust bodies exactly before compilation.
A and S cancel modulo 2^64. X cancels itself with the same message. The
handwritten SMT query independently checks both identities for all state and
message pairs. A changed fixture needs independent review of the checker,
oracle and SMT model. This is a structural source check and solver result.
Rust compilation, hardware and the harness remain trusted.

The native harness starts at 1 because 0 is a fixed point for this transition.
It regenerates messages from loop indices in reverse order. State, loop
counters and the midpoint use constant space. There is no per-step undo log
or message array. Arbitrary mail would require retained inputs or a replay
source. This exercise covers the state field only. It cannot rewind sent mail,
durable commits, resource drops or scheduler decisions.

Before qualification, connect the real frontend and ownership MIR, validate
AttoAssembly lowering, then run through a serial mailbox with recorded input
and compare every recovered state with a separately stored test oracle.
No production grammar, runtime support or machine-code proof is claimed.

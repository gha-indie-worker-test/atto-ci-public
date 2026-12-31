# Actor lifecycle bang syntax v1

Proposed grammar for an initial identifier-only frontend preview. Runtime and backend qualification remain open.

```atto
const snapshot = checkpoint! actor;
const replica = fork! snapshot;
migrate! actor, destination;
hibernate! actor;
restore! snapshot;
suspend! actor;
resume! actor;
terminate! actor;
```

Each line illustrates a separate operation. The examples do not prescribe a sequence of legal state transitions.

```ebnf
capture = "const", name, "=", "checkpoint!", gap, target, ";" ;
clone = "const", name, "=", "fork!", gap, name, ";" ;
transfer = "migrate!", gap, target, ",", name, ";" ;
restore = "restore!", gap, name, ";" ;
control = ("hibernate!" | "suspend!" | "resume!" | "terminate!"), gap, target, ";" ;
target = name | "actor" ;
```

Use normal token trivia except at the bang boundary. The bang attaches directly to the contextual operation name. Require at least one ASCII whitespace character immediately after it, following the existing bang separator rule. Canonical formatting uses one space. A comment alone cannot supply this gap. Keep the comparison spellings `!=` and `!eq` intact. The preview accepts the literal `actor` only in the target slot without changing reserved-word rules elsewhere. Its binding requires a later semantic decision. Other names use ordinary nonreserved identifiers.

Reject compact calls, grouped operands, separated bangs, missing destinations and extra arguments. Examples follow.

```atto
const snapshot = checkpoint!(actor);
const replica = fork! (snapshot);
migrate ! actor, destination;
migrate! actor;
migrate! actor, destination, extra;
hibernate!/*gap*/ actor;
```

## Runtime obligations before admission

- Checkpoint a quiescent arena with schema, logical identity, epoch and inbox progress. Check offsets and preserve aliasing and cycles. Reject live resources without a restoration contract.
- Fork into an isolated execution context. Copies carry no authority to commit production effects. A reusable snapshot cannot duplicate a linear capability.
- Migration must validate the destination image and current source version, atomically advance ownership, and fence old writers at commit. Route arrivals during handoff through durable inbox progress.
- Hibernation releases the resident arena after durable publication. Restore must validate the image and reacquire authority. Suspend and resume control scheduling. Termination retires the incarnation.
- Until typing, effects and lowering are available, a syntactically recognized operation must fail closed. Never compile an operation as a no-op or an ordinary call.

Related experiments in [arena relocation](https://github.com/atto-lang/atto-dst.rs/pull/33) and [VM recovery](https://github.com/atto-lang/atto-dst.rs/issues/32) do not establish guest support.

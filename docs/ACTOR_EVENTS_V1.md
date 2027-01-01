# Actor events v1

A program with general actors (`receive(ActorMail<T>)`) can write down what its
actors did: who was spawned, which message went where, what failed, and what was
restarted. AttoDebugger reads the file. It works the same for guests of
atto-source.llvm and atto-source.cranelift, because the shared native runtime
records the events. No JIT is involved.

## Use

```
ATTO_ACTOR_EVENTS=1 scripts/build-native-source-cli.sh GUEST.o OUT
OUT/native-cli --actor-events NEW_FILE --
```

Without `ATTO_ACTOR_EVENTS=1` the program contains no part of this, and refuses
the option. With it, but without the option, each event costs one comparison.

`NEW_FILE` must not exist. It is created before the guest starts, readable only
by its owner, and written after the last actor has ended. The file has no
message contents.

## Events

| Kind | Recorded by | When |
| --- | --- | --- |
| `spawn` | the creator | the actor is accepted |
| `send` | the sender | the message is in the mailbox |
| `mailbox_pressure` | the sender | the mailbox was full and refused the message |
| `receive` | the receiver | its turn with this message starts |
| `panic_notice` | the actor | a turn or a hook failed |
| `restart` | the actor | it continues as a new incarnation |
| `stop` | the actor | it ended, by itself or after a failure |
| `cancel` | the actor | it was ended from outside |

- A `send` is recorded when the sender's turn commits. What a failed turn sent
  was never delivered, so it has no event.
- `panic_notice` does not say why. The runtime cannot tell an uncaught `throw`
  or `raise` from `panic!` or a checked failure such as an overflow.
- A receive that waits and continues has one `receive`. There are no events for
  waiting, for the end of a turn, or for hooks that succeed.

## File

Tab-separated lines:

```
atto-actor-events-v1
actor  ID  NAME  KEPT  DROPPED
event  SEQUENCE  ACTOR  INCARNATION  IMAGE  KIND  PEER  MAIL
end  EVENTS
```

- Actor 0 is `main` and everything else that is no general actor.
- `SEQUENCE` counts all events of the program from 0. A cause has a lower number
  than its effect: a `send` comes before the `receive` of the same message.
- `INCARNATION` starts at 1 and grows by one with each `restart`.
- `IMAGE` is the code that the actor ran, as in `atto deploy`; 1 is the program.
- `PEER` is the spawned actor or the receiver. `MAIL` is the number of the
  message in the receiver's mailbox. `-` means none.
- A file without the `end` line is not complete.

## Limits

Each actor has a buffer for its last 256 events, and so has actor 0. A full
buffer forgets its oldest event. `DROPPED` counts these, and the numbers in
`SEQUENCE` then have gaps. If no actor dropped any, the sequence has no gaps.

Recording allocates nothing, takes no lock and cannot fail. The buffers take
about 12 KiB for each actor. They stay until the program ends, so this is for
debugging and not for a server that spawns actors without end.

There are no source positions yet: an event names the actor, not the statement.

`tests/actor_events_v1.mjs` checks all of this on compiled guests.

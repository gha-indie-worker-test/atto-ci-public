# Hot upgrade of a general actor, v1

A host can switch one live actor of a running program to newly compiled code,
without restarting the process, the actor or its supervisor. This works for
actors declared with `receive(ActorMail<T>)`. The rules are those of
atto-source.llvm, `docs/general-actor-hot-upgrade-v1.md`, and of atto-spec
chapter 27.

## What happens to the actor

- It keeps its address, mailbox, message order, state and supervisor.
- The switch happens between two messages. Messages that were already queued run
  on the new code.
- A suspended receive finishes on the code it began with. New messages wait
  until then. The native runtime lets them run on the new code if the state
  fields are the same; this one always waits.
- `init` and `on_start` do not run again. A later restart after a failure runs
  `on_start` of the current code and keeps the state.
- `tear_down` runs from the current code.

## What is refused

`UpgradeAsync` answers `Refused` with every reason, and the actor stays as it
was, unless both versions have:

- the same message types, down to the field and enum variant names;
- the same `init` parameters, because a restart uses the first arguments again;
- the same choice of `serial`;
- a way from the old state fields to the new ones.

| Code | Meaning |
| --- | --- |
| `E_UPGRADE_SEAM_INCOMPATIBLE` | other messages, `init` parameters or actor kind |
| `E_UPGRADE_MIGRATE_MISSING` | a field was removed, renamed or retyped, and no block fits |
| `E_UPGRADE_FIELD_UNSOURCED` | a new field has no literal, or a start hook replaces it |

## Other state fields

Fields are compared by name and type, not by order. If they differ, the first of
these is used:

1. an `upgrade from (...)` block of the new version that lists the old fields;
2. a `downgrade to (...)` block of the old version that lists the new fields;
3. nothing, if every old field still exists and every new one has an `int`,
   `bool` or `String` literal that no start hook replaces.

```atto
define actor Store as
  let String label = "";
  let int total = 0;

  upgrade from (String title, int count) as |old, s| -> {
    s.label = old.title;
    s.total = old.count * 10;
  }
  downgrade to (String title, int count) as |cur, s| -> {
    s.title = cur.label;
    s.count = Integer.div_trunc(cur.total, 10);
  }
```

The compiler refuses a block that loses an old field without `drop!`, leaves a
new one without a value, or calls anything. The rules are in atto-spec,
`proposals/actor-upgrade-from-syntax-v1.md`.

An enum whose cases changed is another type. Keep the old enum as it was, give
the new one another name, and convert with `match` in the block:

```atto
define enum Level { Low, High { size: int } }
define enum Height { Flat, Peak { size: int, rest: int } }
...
  upgrade from (int count, Level level) as |old, s| -> {
    s.height = match old.level over
      on Level.Low -> Height.Flat,
      on Level.High { size } -> Height.Peak { size: size, rest: 0 }
    end;
  }
```

The actor drains, the block builds the new state from a copy, and code and state
change together. If the block fails, for example on an overflow, the answer is
`MigrationFailed` and the actor continues on its old code and state. If the
suspended receives take longer than the given time, it is `DrainTimeout`, and
nothing changed either. The host can try again.

## Using it

```csharp
var actors = new SourceActorOperator();
Task<long> program = actors.RunAsync(NominalProgram.RunAsync);

SourceActorImage next = await SourceActorImage.LoadAsync("v2/Program.dll", sha256);
SourceActorStatus store = actors.Actors().First(actor => actor.Name == "Store");
SourceActorUpgradeResult result = await actors.UpgradeAsync(
    store.Id, next["Store"], store.Generation, drain: TimeSpan.FromSeconds(30));
```

- `store.Generation` is what the host last saw. If the actor changed since, the
  answer is `StaleGeneration`.
- `ProgramActors.Versions` has the program's own versions, to go back to.
- `LoadAsync` loads exactly the bytes with the given SHA-256. An image is
  trusted code: the digest proves which one it is, not that it is safe.
- `next.Unload()` frees the image once no actor or suspended receive uses it.
- Guest code has no way to reach an operator.

## Limits

- Loading an image needs the JIT. A NativeAOT host gets `E_UPGRADE_IMAGE`; for
  serial `int` actors it can use [native actor images](ACTOR_IMAGES_V1.md).
- One actor at a time. There is no rollout by type, canary, or control socket
  yet, so `atto deploy` does not reach .NET programs.
- State fields are `int`, `bool`, `String`, enums and `ActorRef`.
- An enum stores at most 1,024 values, counting every case and the enums inside it.
  The written-out definition of a message or state type has at most 65,536 characters.
- HTTP actors cannot be upgraded or have blocks.

`ci/test-general-actor-upgrade.sh` compiles the versions and switches live
actors between them. Two of its programs are the ones atto-source.llvm uses.

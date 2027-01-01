# Durable keyed actors v1

`AttoDurableKeyedActorsV1` runs one actor per key and keeps its state and unread
messages in storage, so a key survives the loss of the process that owned it. Use
`AttoKeyedActorShardsV1` instead when state may be lost with its owner: it is
faster and moves live actors in memory.

Both are host APIs: a program cannot start such an actor itself.

It is the .NET version of
[Java's table](https://github.com/atto-lang/atto-source.java/blob/main/docs/runtime/DURABLE_KEYED_ACTORS_V1.md),
with the same guarantees, the same SQLite tables and the same bytes. That page
explains the guarantees, what happens in a crash, changing owner, and what
happens to saved state when the code changes.

## Declaring it

```atto
define durable actor Counter as
  state { let int count = 0; }

  receive(ActorMail<int> mail): void using state.write {
    self.handle_state(critical-write |s| -> { set s.count <- s.count + mail.value; });
  }
end
```

`durable` says that the runtime stores the actor, so it never runs in memory only:

- `spawn Counter()` does not compile. The host starts one actor per key, with this table.
- `SpawnMailActor` refuses it, and neither an upgrade nor `atto-deploy` can switch an
  actor without storage to a durable version (`E_PERSISTENCE_IO`).
- Its fields are in a `state` block. An `ActorRef` cannot be one of them
  (`E_NON_PERSISTABLE_STATE`).
- It may not declare `load_state` or `save_state` (`E_DURABLE_HOOK_OVERRIDE`), and
  `persistent`, for actors that do, is not supported yet.
- `serial`, `shared` and `isolated` may be combined with it.

The table also runs general actors without the word, as before. Adding or removing it
does not change the saved state.

## Two kinds of actor code

A table takes its versions as `IAttoDurableNodeV1`. There are two kinds, and one
table can only change between versions of the same kind:

| | `AttoShardNodeV1` | `AttoDurableActorRuntimeV1.Node` |
|---|---|---|
| Declared with | a receive that takes an `int` | `receive(ActorMail<T> mail)`, a general actor |
| Messages | `int` | `int`, `bool`, `String`; `T` can also be a union of them |
| State | 1 to 16 fields of `int` and `bool` | fields of `int`, `bool` and `String`, enums of these, and arrays |
| Outputs of a message | its reply | every `self.send(value)`, up to 4,096 |
| `await` inside a receive | No | Yes |
| `init` and `on_start` | No | Once in a key's life |
| Calls | `Tell`, `DispatchNext`, `ConvertIdle` | `TellAsync`, `DispatchNextAsync`, `ConvertIdleAsync` |
| `atto-deploy` | Yes | Not yet |

```csharp
await using var actors = await AttoDurableActorRuntimeV1.StartAsync();
var order = ProgramActors.Versions.Single(version => version.Name == "Order");
using var table = new AttoDurableKeyedActorsV1(store, "tenant", "shop", "Order", 64,
    [actors.Node("v1", order)], (key, id, value) => Publish(key, id, value));
await table.TellAsync("order-7", "message-1", "add two apples");
await table.DispatchNextAsync(table.ShardOf("order-7"));   // in a loop, for each shard
```

`Move` answers `Busy` if the shard is running a message. `MoveAsync` waits for that
message, without holding a thread. Both work for both kinds.

For a general actor:

- State, outputs and the message that caused them are saved in one step. Output `i`
  of message `m` has the ID `m/i`, and the sink may see it again after a crash.
- A failure in a receive saves nothing. The key stops, and its message waits.
- A takeover does not wait for a receive that is waiting. What that receive still
  does is not saved, and the message runs again on the new owner.
- `tear_down` does not run when an owner lets go of a key, because the key lives on.
- `init` cannot have parameters, because a key has no values for them.
- `self.send` is a compile error in an actor that Atto code spawns itself
  (`ACTOR`), in `on_start` and other lifecycle hooks (`ACTOR`), inside
  `handle_state` (`EFFECT`), and for other types than the three above (`TYPE`).

## Differences from Java

The .NET column is for general actors.

| | Java | .NET |
|---|---|---|
| Who runs messages | The executor given to the table | The caller of `DispatchNext(shard)`, or the carriers of `AttoDurableActorRuntimeV1`; the table has no thread |
| Order | One message at a time per key | One message at a time per shard; keys take turns |
| Storage calls | On the executor | On the caller's thread, also in `Tell` |
| Messages and outputs | `int`, `double`, `bool`, `String` | `int`, `bool`, `String` |
| State fields | `int`, `bool`, `String`, enums of these | The same, and arrays |
| State that an `upgrade from` or `downgrade to` block converts | `int`, `bool`, `String`, enums | The same. `int` only for the other kind |
| A receive that waits | Holds no thread, and its key waits | Holds no thread, and its shard waits |

A message or state of a kind that .NET does not support stops the key. Nothing is
overwritten, and Java can still run it.

## Before a deploy

`AttoDurableKeyedActorsV1.Check` lists every state schema in storage with its number
of actors, and every type of waiting message, and says which of them a version would
stop on. It only reads, so the current version can keep running. It also sees what
Java stored. It compares schemas and types, not the values of each actor: a block
can still fail on some of them.

An enum whose cases changed is another type. Keep the old enum, give the new one
another name, and convert the field in an `upgrade from` block.

Trying a version on some shards first, the automatic rollout
(`AttoDurableCanaryV1`) and `ConvertIdle` for keys that get no messages work as in
Java. `Tick` never waits: a shard that is running a message starts no other one for a
moment, and the next `Tick` moves it.

## Changing the versions of a running table

`AddNode` gives a running table another node, with the same requirements as the
constructor. `RemoveNode` forgets one, and then the host may stop its isolate and
unload its code:

```csharp
table.AddNode(newNode);
// Roll it out, for example with AttoDurableCanaryV1. Then, once per old node:
var removed = table.RemoveNode("old");
if (removed.Status != AttoDurableStatusV1.Ok) Report(removed.Reason);
```

A node stays, with status `Busy`, while it owns a shard or still runs a message,
also one of a shard that was taken from it. It also stays while there are saved
actors that the other versions can read only through its `downgrade to` block,
which happens after a rollout was taken back. Call `ConvertIdle` and try again.
The sink cannot call either method.

## With atto deploy

`AttoDurableDeployTargetV1` lets an operator do all of this with
[`atto-deploy`](https://github.com/atto-lang/atto-deploy.rs) while the actors run:

```csharp
var target = new AttoDurableDeployTargetV1(table, nodes, (path, sha256) => ActorImageV1.LoadAsync(path, sha256),
    open: code => [NewNode(code)], close: node => EndNode(node));
endpoint.TryAdd("orders", "Order", target);   // before endpoint.Start()
```

```sh
atto-deploy stage  --cohort orders --image order-v2.so --sha256 "$DIGEST"
atto-deploy canary --cohort orders --steps 1,10,50,100 --samples 500 --step-timeout 120
```

- The members of the cohort are the shards, and a key never changes its shard. So
  all of a key's messages run on one version at a time, and `--key-argument` does
  not apply.
- `stage` runs the check described above, also for the messages that wait. A
  version that would stop an actor, or from which the actors could not come back,
  is refused with the reason.
- A shard moves once its running message is saved. Taking the version back does not
  wait: what was running there runs again on the old version.
- After an abort or a rollback, state that the new version saved is converted back,
  a few actors at a time. Then its image is unloaded. If that cannot finish,
  `Problem` says why, and it is tried again every 30 seconds.

**After a restart** the process continues on the promoted version if the endpoint
has a store. Restore it before the first message, `DispatchNext` or `Resume`:

```csharp
endpoint.TryAdd("orders", "Order", new AttoDurableDeployTargetV1(table, nodes, ActorImageV1.LoadAsync, open, close));
await endpoint.RestoreAsync("/var/lib/shop/deploy", buildCommit, confirmMilliseconds: 10_000);
endpoint.Start();
```

- The stored version gets all shards before the first actor runs, also if several
  deploys lie between it and the built-in version. The built-in nodes then leave.
- If the table was used before, or the stored version would stop more actors than
  the built-in one, the built-in one runs, and the endpoint reports it.
- Files, counted starts and damaged records: see
  [After a restart](GENERAL_ACTOR_UPGRADE_V1.md#after-a-restart).

Without a store, and after a new build, the process runs the version it was built
with. So build the promoted version into the next program, or pass it as `newer` if
it has a `downgrade to` block. Otherwise the actors that it saved stop, with their
data unchanged.

## One file, both backends

A key can move between a Java and a .NET owner through a shared file, if both run
the same actor: the state schema is a hash of its field names, types and whether
they are `let` or `val`. If their versions differ, the state is converted. Use the
same tenant, domain and actor type on both sides. Close one owner before starting
the other. If both run, the store still stops the earlier one from saving.

`Array<T>` of `int`, `bool` or an enum without payloads, and `InvertedArray<T>` of a
class with such fields, can be saved on .NET only, because Java does not have them in
actor state yet. Each message saves the whole array again. A new version carries an
array of the same type; a migration block cannot change one yet. A column starts with
a letter for its type, so `String` and `double` columns can follow later.

An enum is saved as the name of its case and its payload. The backends give an enum
the same schema unless it is declared in a named module or writes its own numbers
(`Low = 5`). Then a key that the other backend saved stops, with its data kept.

The table `durable_state_schemas` holds the fields and types of every state schema
that was saved, with a fingerprint for each enum. A conversion needs it, because the
saved bytes do not say what an enum's cases were. State with an enum that was saved
before this table existed can be converted once the version that saved it has run
again.

## Limits

- An `int` message has no other type than `int`. If the next version gives it another
  meaning, nothing notices. A value for a version whose messages carry none stops
  the key.
- The sink runs under the shard's lock, so it must be short.
- A key's actor stays in memory once started. One `AttoDurableActorRuntimeV1` holds at
  most 65,536.
- The state of one key is at most 1 MiB, which is about 131,000 `int` elements. A message
  that makes it larger stops the key and changes nothing.
- A message needs one save to arrive and one to finish, and each waits for the drive.
- Needs the system's `sqlite3` library.

## Evidence

`verification/AttoDurableKeyedActorsChecks.cs` runs a compiled Atto actor on a
real SQLite file: restart, order, move, takeover, a replaced process that commits
late, crashes, storage failures before and after the commit, and upgrades and
downgrades of saved state, with the same actors and numbers as Java's test. One check compares the stored bytes with ones Java wrote.

`verification/Ores.Net.DurableKeyedActors` runs the same checks, then kills the
owning process with SIGKILL at random moments, switches between two versions of the
code on the way, and checks that every accepted message was applied once and in
order:

```sh
dotnet run --project verification/Ores.Net.DurableKeyedActors -c Release -- 100
```

`ci/test-durable-general-actors.sh 100 native` does both for general actors. It
compiles several versions of `ledger.atto`, `gauge.atto` (enums) and `shelf.atto`
(arrays) from `verification/fixtures/durable-general-actors-v1`. Java runs the first
two unchanged, and both check the same schema, state and message bytes.

The workflow `durable-keyed-actors.yml` runs all of this with NativeAOT binaries on
Linux. SIGKILL does not show what a power loss would do.

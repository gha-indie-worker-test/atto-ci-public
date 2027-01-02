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
| State | 1 to 16 fields of `int` and `bool` | fields of `int`, `double`, `bool` and `String`, enums of these, and arrays |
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
| State fields | `int`, `bool`, `String`, enums of these | The same, `double`, and arrays |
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
- If the process ends while a version is being tried, the next one starts on the version
  before, as after an abort. It also loads the tried version, which gets no traffic: the
  keys that it saved go on through its `downgrade to` block, and it is unloaded once all
  are converted. A crash between a promote and its record ends the same way. If that
  version cannot be loaded, the endpoint reports it, and keys that only it can read stop
  until it is staged again.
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

`Array<T>` of `int`, `double`, `bool`, `String` or an enum without payloads, and
`InvertedArray<T>` of a class with such fields, can be saved on .NET only, because Java
cannot save them yet. Each message saves the whole array again, and a state may have
1 MiB. A new version carries an array of the same type; a migration block cannot change
one yet.

A `double` is saved as its 64 bits, so `NaN` and `-0.0` come back unchanged. Java does
not save one in state yet. In the saved bytes, a value or a column starts with a number
for its type: 1 `int`, 2 `bool`, 3 `String`, 4 an enum, 8 `double`. 6 is an `Array` and 7
an `InvertedArray`. Java uses 5 for a reference to an actor.

An enum is saved as the name of its case and its payload. The backends give an enum
the same schema unless it is declared in a named module or writes its own numbers
(`Low = 5`). Then a key that the other backend saved stops, with its data kept.

The table `durable_state_schemas` holds the fields and types of every state schema
that was saved, with a fingerprint for each enum. A conversion needs it, because the
saved bytes do not say what an enum's cases were. State with an enum that was saved
before this table existed can be converted once the version that saved it has run
again.

## Several processes

Several processes on one machine can run one actor type on one file, and share its shards:

```csharp
var table = new AttoDurableKeyedActorsV1(store, ..., share: new("web-1"));
while (running) {
    foreach (var shard in await table.ShareAsync()) await table.DispatchNextAsync(shard);
    // ... and wait a little if there was nothing to do
}
```

- **Who runs a shard.** Each process gets the same number of shards, or one more. When one
  joins, the others give it some of theirs, each after its running message. All processes
  need the same number of shards; `ShareAsync` refuses another one.
- **Messages.** Any process may accept a message for any key. The process that has the
  key's shard finds it in the file at its next `ShareAsync`.
- **A process that dies.** It counts as dead when it has not called `ShareAsync` for the time
  of its lease, 10 seconds if `share` does not say. Then the others take its shards and run
  the messages that wait there. A process that disposes its table gives its shards back at
  once.
- **A process that was only slow** may still believe that it has a shard. That does no harm:
  a key is activated only if the process has the shard, in the same transaction, and
  activating raises the key's epoch, without which nothing is saved. `DispatchNextAsync`
  then returns `NotOwner`. An output can be delivered by both, with the same id.
- **A key that stopped** is stopped only in the process where it did. When its shard moves, the
  next process tries it again.
- **Code.** Each process has its own nodes and its own deploys. A process with an older version
  cannot continue keys that a newer one saved, unless it was given the newer one.
  They stop there. A canary counts only the messages of its own process: if the shards that try
  the new version are in other processes, it ends without evidence and goes back.

SQLite lets one process write at a time. A process that stands still in the middle of a
write, for instance in a debugger, blocks all others until it goes on or ends. After 30
seconds their calls fail, and the keys that they were saving stop. While one stands
still in a read, the file's log (`-wal`) cannot be reset and grows with every message.

The tables are `durable_processes` and `durable_shards`. A table without `share` does not
look at them, so do not use both kinds on one file at the same time.

## How long a message id is remembered

The id of a message stays for 7 days after the message was accepted, because it is what
recognizes a repeat. After that the same id runs again. The constructor's `remember` sets
another time, and `Timeout.InfiniteTimeSpan` keeps ids for ever. An id also stays until
its message has run and its outputs were delivered.

Old ids are removed by the calls that run messages, 256 at a time, and a search starts at
most once an hour. There is no thread for it, so a table that runs nothing removes nothing.
The table `durable_inbox_times` notes which message was the newest at each search. A file
that is older than this rule is therefore cleaned 7 days after its first note. Owners that
share a file should use the same time: the shortest one counts for all.

## Watching it

`table.Report(20)` says how the table is doing: how many keys are in memory, which keys stopped
and why (here the first 20), how many messages wait to run and how many outputs to be delivered,
what each node did, how long the saves take, and why old ids could not be removed, if so. It
counts in the store, so ask every few seconds and not for every message.

`OpenMetrics()` gives the numbers as text that Prometheus and others read. The host serves it, as
`application/openmetrics-text; version=1.0.0; charset=utf-8`. The names are those of Java, and
[its table of what to watch](https://github.com/atto-lang/atto-source.java/blob/main/docs/runtime/DURABLE_KEYED_ACTORS_V1.md#watching-it)
applies. Names and reasons of keys are not in the text, as they can be private.

## Limits

- An `int` message has no other type than `int`. If the next version gives it another
  meaning, nothing notices. A value for a version whose messages carry none stops
  the key.
- The sink runs under the shard's lock, so it must be short.
- Each shard keeps the actors of up to 256 idle keys in memory (`idleKeys`). Of more, it drops
  the one that was idle for longest. Its next message loads it again, which costs a write.
  One `AttoDurableActorRuntimeV1` holds at most 65,536 actors.
- The state of one key is at most 1 MiB, which is about 131,000 `int` elements. A message
  that makes it larger stops the key and changes nothing.
- A message needs one save to arrive and one to finish, and each waits for the drive.
  Saves that wait at the same moment share one transaction, up to 64 of them, so many keys at
  once are much faster than one key. A save holds its thread and its shard, so no more of them
  share than there are threads and shards. If one save is refused, the others are still made. If the transaction itself
  fails, as with a full disk, all of them fail and nothing is saved.
- Needs the system's `sqlite3` library. On Windows that is `winsqlite3.dll`, unless
  the application ships its own `sqlite3.dll` beside it. If that file does not load,
  the store fails to open. PATH is not searched.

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
(arrays) and `notes.atto` (text and doubles) from `verification/fixtures/durable-general-actors-v1`. Java runs the first
two unchanged, and both check the same schema, state and message bytes.

The workflow `durable-keyed-actors.yml` runs all of this with NativeAOT binaries on
Linux. SIGKILL does not show what a power loss would do.

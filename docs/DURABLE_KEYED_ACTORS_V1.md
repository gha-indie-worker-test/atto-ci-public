# Durable keyed actors v1

`AttoDurableKeyedActorsV1` runs one actor per key and keeps its state and unread
messages in storage, so a key survives the loss of the process that owned it. Use
`AttoKeyedActorShardsV1` instead when state may be lost with its owner: it is
faster and moves live actors in memory.

Both are host APIs. Neither is reachable from Atto source.

It is the .NET version of
[Java's table](https://github.com/atto-lang/atto-source.java/blob/main/docs/runtime/DURABLE_KEYED_ACTORS_V1.md),
with the same guarantees, the same SQLite tables and the same bytes. That page
explains the guarantees, what happens in a crash, changing owner, and what
happens to saved state when the code changes.

## Differences from Java

| | Java | .NET |
|---|---|---|
| Who runs messages | The executor given to the table | The caller of `DispatchNext(shard)`; the table has no thread |
| Order | One message at a time per key | One message at a time per shard; keys take turns |
| Storage calls | On the executor | On the caller's thread, also in `Tell` |
| Messages and replies | `int`, `double`, `bool`, `String` | `int` |
| State fields | `int`, `bool`, `String` | `int`, `bool`, 1 to 16 of them |
| State that an `upgrade from` or `downgrade to` block converts | `int`, `bool`, `String` | `int` |
| Waiting inside a receive | Yes | No |

A message or state of a kind that .NET does not support stops the key. Nothing is
overwritten, and Java can still run it.

## Before a deploy

`AttoDurableKeyedActorsV1.Check` lists every state schema in storage with its number
of actors, and every type of waiting message, and says which of them a version would
stop on. It only reads, so the current version can keep running. It also sees what
Java stored. It compares schemas and types, not the values of each actor: a block
can still fail on some of them.

Trying a version on some shards first, the automatic rollout
(`AttoDurableCanaryV1`) and `ConvertIdle` for keys that get no messages work as in
Java. One difference: `Tick` moves shards itself, so it can wait for a message that
another carrier is running, at most the table's drain deadline.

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

**A restarted process runs the version it was built with.** A promoted version is
not stored. Before the next restart, build it into the program, or pass it as
`newer` if it has a `downgrade to` block. Otherwise the actors that it saved stop,
with their data unchanged.

## One file, both backends

A key can move between a Java and a .NET owner through a shared file, if both run
the same actor: the state schema is a hash of its field names, types and whether
they are `let` or `val`. If their versions differ, the state is converted. Use the
same tenant, domain and actor type on both sides. Close one owner before starting
the other. If both run, the store still stops the earlier one from saving.

## Limits

- All messages are stored as an `int`. If the next version gives that `int` another
  meaning, nothing notices. A value for a version whose messages carry none stops
  the key.
- The sink runs under the shard's lock, so it must be short.
- A key's actor stays in memory once started.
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

The workflow `durable-keyed-actors.yml` does this with a NativeAOT binary on
Linux. SIGKILL does not show what a power loss would do.

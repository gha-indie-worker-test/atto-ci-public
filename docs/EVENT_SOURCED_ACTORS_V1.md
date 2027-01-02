# Event-sourced durable actors

An event-sourced actor keeps every change as an event in SQLite, and comes back with the
same state after a crash. `oresnet` compiles it ahead of time, without a JIT.

The C++ runtime in atto-source.llvm stores the events. That repository's
`docs/EVENT_SOURCED_ACTORS_V1.md` explains the language and the guarantees. atto-spec's
`architecture/event-sourced-storage-v2.md` describes the files.

## In a .NET program

```bash
oresnet emit-event-sourced-actor-v1 bank_account.atto --out BankAccount.g.cs
bash scripts/build-event-sourced-runtime.sh path/to/atto-source.llvm path/to/program
```

The first command writes C# that belongs in your project, which must set
`AllowUnsafeBlocks`. The second one builds the native library `atto_event_sourced`, which
must be next to your program. It needs SQLite.

```csharp
using Ores.Net.Runtime.EventSourcing;
using static Atto.Generated.EventSourced_BankAccount;

using var store = new EventSourcedStoreV1("/var/lib/bank/bank.db", "tenant-a");
using var account = Open(store, "account-42");

var reply = account.Submit("operation-1", new Command.Deposit { amount = 50 });
if (reply.Status == EventSourcedStatusV1.Refused) Console.WriteLine(reply.Detail);
Console.WriteLine(account.State.balance);
```

- The class is called `EventSourced_` and the name of the actor, in `Atto.Generated`.
- It has a C# record for each record of the actor, and a record with one nested record per
  case for each enum. `int` is `long` in C#. The names are those of the .atto file. If C# does
  not allow a name in its place, it gets an underscore at the end, such as `Equals_`.
- `reply.State` is there only if `reply.HasState`. A command that was stored before has none.
- Opening an actor makes you its only owner. The owner before you gets `Stale`.
- To retry, send the same operation ID with the same command. It is stored once.
- `Refused` is stored and final. `Fault` means that nothing was stored.
- After `OutcomeUnknown` the actor is stopped. Open it again and retry.
- Every method waits for the disk on the thread that calls it. If that is a problem, use the
  service below.

If the actor `Publishes` effects, send them after each command and after opening:

```csharp
foreach (var effect in account.TakeEffects())
{
    receiver.Submit(effect.Id, CommandFor(effect.Value)); // The ID makes a repeat harmless.
    account.Confirm(effect);                              // Once the receiver has stored it.
}
```

`effect.Value` throws `EFFECT_TYPE_CHANGED` if an older version of the actor stored the effect
with a different type. `effect.Type` and `effect.Encoded` still have it then.

`SubmitEncoded`, `EncodedState` and `TakeEncodedEffects` do the same with the stored bytes.

## Without blocking

`EventSourcedServiceV1` runs the actors on an `ActorRuntime`, and no caller waits for the
disk. Use it if you have many actors, or if your code runs in an actor's turn.

```csharp
await using var runtime = new ActorRuntime();
using var store = new EventSourcedStoreV1("/var/lib/bank/bank.db", "tenant-a");
await using var service = new EventSourcedServiceV1(runtime, store);
await using var account = await OpenAsync(service, "account-42");

var reply = await account.SubmitAsync("operation-1", new Command.Deposit { amount = 50 });
```

- The actors decide on the runtime's shared carriers. All disk work of a store happens in one
  isolated actor, which has a carrier of its own.
- An actor takes one command at a time, in the order of the calls. Up to 1,024 more can wait.
  The next one gets `Unavailable` with the detail `FULL`, and nothing is stored. The
  constructor can set another number.
- `account.State` is the state after the last reply. The effects of a command are in
  `TakeEffects` before its reply comes.
- Disposing an actor or the service finishes the commands that were accepted. Dispose the
  service before the runtime. If the runtime ends first, every command still gets an answer,
  but it can be `OutcomeUnknown`.

### Several actors together

A transfer changes two accounts. `CommitAsync` stores both changes or none, also if the
program crashes:

```csharp
var reply = await service.CommitAsync("transfer-17",
    ada.Command(new Command.Withdraw { amount = 5 }),
    bob.Command(new Command.Deposit { amount = 5 }));
```

- If one actor says no, none changes. The reply is `Refused`, `reply.Part` is the number of the
  first command that was refused, and `reply.Detail` is the reason. `reply.Replies` has the
  reason of each actor. A refusal is stored and final.
- To retry, use the same operation ID with the same actors and commands, in any order.
- The transaction waits in the queue of each actor. Until the reply, these actors take no other
  command. If one of the queues is full, the transaction gets `Unavailable` and waits in none.
- After `OutcomeUnknown`, all of the actors are stopped. Open them again and retry.
- The actors can have different types. There are at most 64, and all of them belong to this
  service. The actors of `Open`, without a service, have no transactions.

## On several computers

The actors can also live on the nodes of
[atto-eventlog.rs](https://github.com/atto-open-infra/atto-eventlog.rs). With five nodes,
nothing is lost and work goes on when two of them fail.

```bash
EVENTLOG=path/to/atto-eventlog.rs \
  bash scripts/build-event-sourced-runtime.sh path/to/atto-source.llvm path/to/program
```

This also builds the library `atto_eventlog_c`, which must be next to your program too. It
needs cargo and protoc. Use the commits that this repository tests, in
`verification/fixtures/event-sourced-actor-v1/SOURCE` and `EVENTLOG_SOURCE`. Then open the
nodes instead of a file:

```csharp
using var store = EventSourcedStoreV1.OpenNodes("/etc/bank");
```

The directory has the addresses of the nodes in `journal.conf`, and your certificate. The
README of atto-eventlog.rs explains both. Everything else stays the same, except:

- Opening an actor does not take it from an owner that is still there. `OpenAsync` waits until
  that owner lets go or is gone. `Open` throws an `EventSourcedExceptionV1` with the code
  `HELD`.
- The service keeps its actors by itself. Without the service, call `store.Renew()` several
  times in each lease. An owner that is late loses its actors and gets `Stale`.

## As an object file

```bash
bash scripts/build-event-sourced-actor.sh bank_account.atto bank_account.o
```

The object is for C++ programs and has the same interface as those from atto-source.llvm
and atto-source.cranelift. It is compiled as an [actor image](ACTOR_IMAGES_V1.md) is, so it
has no .NET runtime in it and imports nothing. Its size is about 9 KB.

## Other compilers

The LLVM, Cranelift and .NET compilers accept the same programs, and an actor can move
between them with its data. An owner only uses a saved state that the same compiler
wrote. If another one wrote it, the owner computes the state again from the events.

## Limits

- Actors written in AttoLang cannot call these actors yet. Only C# can.
- Actors in different files, or in different groups of computers, cannot change together.
- Linux and macOS only. Build everything on the same system and processor type.

## Tests

`dotnet run --project verification/Ores.Net.Tests -c Release -- --event-sourced-actors`
checks which programs are accepted, and the stored names and types. It is also part of
the full suite.

`bash ci/test-event-sourced-actors.sh LLVM PART` runs the tests of atto-source.llvm with
actors from this compiler. `LLVM` is a checkout of the commit in
`verification/fixtures/event-sourced-actor-v1/SOURCE`.

| Part | What it checks |
|---|---|
| `host` | stored bytes, kills, replaced owners and damaged files, in .NET programs |
| `native` | the same, in .NET programs that were compiled ahead of time |
| `async`, `async-native` | the service that does not block: order, full queues, owners, effects, transactions, shutdown, kills |
| `nodes`, `nodes-native` | that service on five nodes: kills of owners and nodes, and frozen owners |
| `async-power` | power cuts of a simulated disk under that service (Linux, root) |
| `storage` | the same as `host`, in C++ programs |
| `syntax` | the same programs are accepted, and each one compiles, also its C# types |
| `service` | the actors on the C++ actor runtime, with random kills |
| `compare` | the same results as atto-llvm on random values, and files that both use in turn |
| `power` | power cuts of a simulated disk (Linux, root) |

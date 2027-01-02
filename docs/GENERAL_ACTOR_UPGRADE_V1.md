# Hot upgrade of a general actor, v1

A host can switch one live actor of a running program to newly compiled code,
without restarting the process, the actor or its supervisor. This works for
actors declared with `receive(ActorMail<T>)`. The rules are those of
atto-source.llvm, `docs/general-actor-hot-upgrade-v1.md`, and of atto-spec
chapter 27.

## What happens to the actor

- It keeps its address, mailbox, message order, state and supervisor.
- The switch happens between two messages. Messages that were already queued run
  on the new code, unless it cannot read them (see "Other messages").
- A suspended receive finishes on the code it began with. New messages wait
  until then. The native runtime lets them run on the new code if the state
  fields are the same; this one always waits.
- `init` and `on_start` do not run again. A later restart after a failure runs
  `on_start` of the current code and keeps the state.
- `tear_down` runs from the current code.
- `Array` and `InvertedArray` fields keep their elements. They are copied into
  the array classes of the new program, if the element type is the same, with
  every field of a class. An actor with such a field cannot have migration
  blocks yet.

### How long a message waits

An upgrade is one turn of the actor, so messages wait for its migration block and for nothing else once the old receives have
ended. `ci/measure-general-actor-upgrade.sh` sends messages to a live actor one at a time while it is upgraded again and
again. This is how much longer the first message of the new code took than an ordinary one, at the median of 300 upgrades on an
Apple M4 Max that was busy with other work:

| Upgrade | Added |
|---|---|
| New code, same state | 0.07 ms |
| Migration, 4 bytes of text | 0.08 ms |
| Migration that copies 1 MiB of text | 0.5 to 0.7 ms |
| Migration that copies 8 MiB of text | 5 to 5.5 ms |

An ordinary message took 0.2 to 0.4 ms, most of it in the pipes between the two programs. Slow outliers of about 12 ms are as
frequent without an upgrade.

## What is refused

`UpgradeAsync` answers `Refused` with every reason, and the actor stays as it
was, unless both versions have:

- messages that can be written down for another program: numbers, `String`,
  enums, and classes of these;
- the same `init` parameters, because a restart uses the first arguments again;
- the same choice of `serial`;
- a way from the old state fields to the new ones.

| Code | Meaning |
| --- | --- |
| `E_UPGRADE_SEAM_INCOMPATIBLE` | other `init` parameters or actor kind, or messages that cannot be compared |
| `E_UPGRADE_MIGRATE_MISSING` | a field was removed, renamed or retyped, and no block fits |
| `E_UPGRADE_FIELD_UNSOURCED` | a new field has no literal, or a start hook replaces it |

The compiler can tell before anything is shipped:

```sh
oresnet check-actor-upgrade v1/program.atto v2/program.atto
```

It applies the same rule as the running program. It prints every refusal and
exits with 1, or exits with 0 and lists the messages that changed and whether
the actor or its senders should be upgraded first. An actor that the new version
no longer defines is refused with `E_UPGRADE_ACTOR_REMOVED`. Imports are looked
up next to each program.

## Other messages

Both versions can read a message if its type is the same, by its full
definition. For an enum message only the variant that was sent counts: if the
other version has a variant with the same name and payload, in an enum of the
same name, it is the same message. Its position does not matter. So variants
can be added, removed and moved.

Every accepted message is handled. If the new code cannot read a queued message,
the actor stays on the old code up to and including the last such message. Then
it switches, and the messages behind it run on the new code. The time for this
is part of `drain`. If it runs out, the answer is `DrainTimeout` and the actor
keeps its old code and all its mail, unless it [gives way](#when-the-time-is-over).

A send is checked when it is made:

| The message can be read by | `send` returns |
| --- | --- |
| the code it runs and the code it is switching to | `Ok` |
| not the code it is switching to | `Err`, `CLOSED` |
| only the code it is switching to | `Err`, `FULL`: try again after the switch |

If an actor changes its messages, upgrade the actors that send to it as well.
Until then their sends can be refused. A program that ignores the result of
`send` loses those messages.

## Other state fields

Fields are compared by name and type, not by order. If they differ, the first of
these is used:

1. an `upgrade from (...)` block of the new version that lists the old fields;
2. a `downgrade to (...)` block of the old version that lists the new fields;
3. nothing, if every old field still exists and every new one has an `int`,
   `double`, `bool` or `String` literal that no start hook replaces.

```atto
define actor Store as
  state { let String label = ""; let int total = 0; }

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
suspended receives and old mail take longer than the given time, it is `DrainTimeout`, and
nothing changed either. The host can try again.

## When the time is over

Whoever upgrades chooses what happens to an actor that has not finished its old
work in time (atto-spec chapter 27, rule 12):

| Policy | When `drain` is over |
| --- | --- |
| roll back, the default | The actor keeps its old code, its receives and its mail. |
| cancel | The actor gives up what holds it back, and then switches. |

Cancel does this:

- **Receives** are cancelled. Each runs its `defer` and `finally` blocks on the old
  code, and its tasks end with it. What a cleanup writes to the state moves along.
- **Old mail** that only the old code can read is lost when the actor switches, although
  its `send` returned `Ok`. Mail that the new code can read stays, in order.
- The program writes a line to standard error when it cancels receives, and one when it
  switches without some messages:
  `actor Store changes its code late: receives cancelled=1 messages lost=0`.

The cleanup gets the same time once more. If it takes longer, the actor keeps its old
code after all, with `DrainTimeout`. It then also keeps all of its mail, and so it does
if the migration fails. Cancelled receives do not come back. A start hook that still runs is not cancelled. A cancelled receive is no failure,
but a panic in its cleanup restarts the actor on its old code, which then switches.

- For one actor: `UpgradeAsync(..., drain, cancel: true)`.
- For one deploy: `atto-deploy stage --drain-policy cancel` or `roll-back`. It holds for
  every actor that this deploy moves, also back, until the version is promoted or dropped.
- For all other deploys: `SourceActorDeploy.DrainPolicy`.

## Using it

```csharp
var actors = new SourceActorOperator();
Task<long> program = actors.RunAsync(NominalProgram.RunAsync);

SourceActorImage next = await SourceActorImage.LoadAsync("v2/Program.dll", sha256);
SourceActorStatus store = actors.Actors().First(actor => actor.Name == "Store");
SourceActorUpgradeResult result = await actors.UpgradeAsync(
    store.Id, next["Store"], store.Generation, drain: TimeSpan.FromSeconds(30));
```

- `store.Queued` is the number of accepted messages that no receive has begun.
- `store.Generation` is what the host last saw. If the actor changed since, the
  answer is `StaleGeneration`.
- `ProgramActors.Versions` has the program's own versions, to go back to.
- `LoadAsync` loads exactly the bytes with the given SHA-256. An image is
  trusted code: the digest proves which one it is, not that it is safe.
- `next.Unload()` frees the image once no actor or suspended receive uses it.
- Guest code has no way to reach an operator.

## Deploying to all actors of a type

The host can open a control socket. Then `atto-deploy` changes the running
program, with the same commands as for LLVM programs:

```csharp
var actors = new SourceActorOperator
{
    Deploy = new SourceActorDeploy("/run/shop/ctl", ProgramActors.Versions, SourceActorImage.LoadAsync)
};
await actors.RunAsync(NominalProgram.RunAsync);
```

```sh
export ATTO_DEPLOY_SOCKET=/run/shop/ctl
atto-deploy inspect
atto-deploy stage   --cohort Store --image "$PWD/v2/Program.dll" --sha256 "$DIGEST"

# by hand
atto-deploy traffic --cohort Store --percent 10
atto-deploy traffic --cohort Store --percent 100
atto-deploy promote --cohort Store

# or let the process do it
atto-deploy canary  --cohort Store --steps 1,10,100 --samples 50 --step-timeout 60
```

`atto-deploy` can also build the new version itself and change only what differs:

```sh
export ATTO_NET=/opt/atto/oresnet   # from `dotnet build compiler/Ores.Net.Compiler`
atto-deploy changed --source shop.atto --compiler atto-net
atto-deploy release --from running/shop.atto --source shop.atto --compiler atto-net
```

- `oresnet print-actor-code-v1 shop.atto` prints a SHA-256 for the code of each actor
  type and for `main`, and who sends and starts what. `inspect` shows the same
  digests for what the process runs: `main_code`, `stable_code` and `candidate_code`.
- A digest covers all code that the type can reach. Names of functions, comments, and
  changes elsewhere in the program do not count. Two compilers, and two versions of
  one, have different digests.
- `oresnet build-actor-image-v1 shop.atto v2.dll` builds the image alone and prints its
  SHA-256. The same source, compiler and SDK give the same bytes. The process
  must have the same version of the Atto runtime as the compiler.

Every actor type of the program is a cohort with its name. The protocol is
`atto-deploy-control/1`, from atto-source.llvm,
`docs/ATTO_DEPLOY_CONTROL_V1.md`. The rules are:

- `stage` checks the version and changes no actor.
- `traffic` picks the actors by version and actor ID. A higher share keeps those
  that already moved.
- All picked actors can move, or none does. Each one switches as described
  above, so the command does not wait for it. `inspect` counts the ones that
  kept their code as faulty.
- New actors start on the version that is picked for them.
- If the new state has no way back to the old one, only 100 percent is allowed,
  and there is no canary.
- The canary counts receives that finish and failures on the new version. A
  failed switch and a failed start are failures. It takes the version back when
  there are too many, or too few receives in the time for a step.
- `atto-deploy` can run one canary in several processes. If one of them dies, also
  if it starts again at once, the version goes back in all of them.
- `inspect` shows `draining`, the actors that have not switched yet, and what was given
  up since the last `stage`: `receives_cancelled` and `messages_lost`.
- An operation runs once. A repeated request gets the first answer again.
- A replaced image is unloaded once no actor or suspended receive uses it.

### By service name

Instead of a path, give the name of the service:

```csharp
Deploy = SourceActorDeploy.ForService("shop", ProgramActors.Versions, SourceActorImage.LoadAsync)
```

`atto-deploy inspect --service shop` then finds all its processes, also those of
LLVM programs with that name. Each process has the socket `DIR/shop/PID.sock`. DIR is
`$ATTO_DEPLOY_DIR`, or `/tmp/atto-deploy-UID`. The next process that starts removes
the socket of one that crashed.

### By customer

If an actor is started with what it belongs to, such as
`init(String customer, int number)`, a version can be tried by customers:

```sh
atto-deploy stage   --cohort Cart --image "$PWD/v2/Program.dll" --sha256 "$DIGEST" --key-argument customer
atto-deploy traffic --cohort Cart --percent 5
```

Now 5 percent of the customers have the new version, each with all of their
carts, and the same ones in every process. `customer` is an
argument of `init`; its position, here `1`, works as well. It must be an `int` or
a `String`, and any other answers `INVALID_ARGUMENT`.
The value is the one the actor was first started with. A reserved actor belongs
to nobody until it is spawned; before that it changes only at 100 percent. The
keys are those of atto-common-source, `contracts/v1/hot-deploy`.

### After a restart

Without a store, a restarted program runs the versions it was built with. With
one, the actors of a type start on its promoted version:

```csharp
Deploy = new SourceActorDeploy("/run/shop/ctl", ProgramActors.Versions, SourceActorImage.LoadAsync)
{
    Store = "/var/lib/shop/deploy"
}
```

- **What is kept.** `stage` copies the image into the store, so the original file
  can go away. `promote`, and a canary that promotes, record which copy is current.
  Actor state and versions that were never promoted are not kept.
- **One receipt survives:** that of the `promote` or `canary-start` behind the
  recorded version. After a restart `receipt` still answers for its ID, with
  `before_restart 1`, and the same `promote` sent again runs nothing. All other
  old IDs are `OUTCOME_UNKNOWN`. A runtime built before this existed reports such
  a record as damaged and runs the version that it was built with.
- **Saved actors** keep their state, so `stage` also records the version that is being
  tried, as `COHORT+SHA256.record`, until it has left or its promotion is recorded.
  See [DURABLE_KEYED_ACTORS_V1](DURABLE_KEYED_ACTORS_V1.md).
- **At start** the copy is loaded only if it still has the recorded SHA-256. A
  version that cannot be used is reported on standard error, and the type starts
  as it was built.
- **A start counts as good** once the program has run for `Confirm` (10 seconds)
  or has returned 0. After three starts in a row that were not good, the program
  runs the version it was built with until something is promoted again.
- **Ordinary releases win.** What was promoted on another build of the program or
  of its runtime is removed, also if that build comes back later. Compiling the
  same source again makes another build.
- **If the store cannot be written**, `stage` is refused. A `promote` still
  happens. Its answer then shows that a restart would run something else, and
  each later request tries to record it again.
- **One process for each store.** The directory must exist and be closed to other
  users, or the program does not start. Do not give it to an LLVM program too: the
  two do not see each other's lock.

`inspect` shows what a restart would run as `after_restart`. The files are those of
atto-source.llvm, [ATTO_DEPLOY_CONTROL_V1.md](https://github.com/atto-lang/atto-source.llvm/blob/main/docs/ATTO_DEPLOY_CONTROL_V1.md#surviving-a-restart).
The store has been tested with killed processes, not with power loss.

### Signed versions

With a file of trusted keys, the program takes only versions that are signed with one
of them:

```csharp
Deploy = new SourceActorDeploy("/run/shop/ctl", ProgramActors.Versions, SourceActorImage.LoadAsync)
{
    TrustedKeys = "/etc/shop/deploy.keys"
}
```

```sh
atto-deploy keygen --out deploy.pem --name release-2027   # prints the line for deploy.keys
atto-deploy stage --cohort Store --image "$PWD/v2/Program.dll" --sha256 "$DIGEST" --sign-with deploy.pem
```

- A signature is for one version and one actor type. `stage` refuses anything else
  before any code of the version is loaded.
- The store keeps the signature, and the next process checks it again. If no trusted
  key made it, the type starts as it was built.
- Only `stage` needs a key. Whoever can connect can still move traffic, promote,
  abort and roll back versions that were staged.
- The program does not start if the file has no key, more than 16, or a line that is
  not a key, or if its group or others can write it. Keep it, and the way the program
  is started, out of reach of those who only deploy.
- Without `TrustedKeys` only the SHA-256 is checked, and a request with a signature
  is refused.

The format is that of every Atto runtime: atto-common-source
`contracts/v1/hot-deploy/README.md`.

### HTTP actors

Give the host the program's HTTP actors too:

```csharp
Deploy = new SourceActorDeploy("/run/shop/ctl", ProgramActors.Versions, SourceActorImage.LoadAsync)
{
    Http = ProgramActors.HttpVersions
}
```

Each actor that `http.handler("Counter")` can name is then a cohort with its name,
and the same commands change it while it serves requests. Only programs with an
HTTP actor have `HttpVersions`.

- **Share:** each pool gives the new version that share of its workers, at least
  one if it is above 0. Requests go to the workers in turn. A handler without
  `pooled` gives it that share of the requests.
- **Switching:** a worker changes its code when it has no request, and keeps its
  state. `on_start` does not run again. An idle worker switches at once. Busy ones
  take turns: one gets no new requests until it is idle, or until `Drain` has
  passed, and is then tried again a second later. If it is the only worker, new
  requests wait for it meanwhile.
- **Canary:** a good sample is an answer below 500 from the new version. A failure
  is an answer from 500 on, a crash or a timeout. A client that left counts as
  neither. A pool without requests never promotes a version.
- **State:** the rules are those of other actors, but there are no blocks. So a new
  field needs a literal that `on_start` does not replace, and a version with a new
  field has no way back: it takes all requests or none, and cannot be a canary.
- **After a failure** the state from before the upgrade is not available. Going back,
  also after a failed canary, converts the worker's present state. A worker that
  crashed is replaced by one with the state of a new actor.
- **After a restart** the workers start on the promoted version if there is a store.
- `--key-argument` is refused, because a request has no start arguments, and
  `--drain-policy`, because a deploy never cancels a request.

`check-actor-upgrade` compares the HTTP actors too.

`ci/test-proxy-hot-upgrade.sh` replaces the worker of a reverse proxy while 64 clients load it.

### Time and access

`Drain` is the time one actor gets to finish its suspended receives and old
mail, 30 seconds by default, and `DrainPolicy` says [what happens then](#when-the-time-is-over). `Add` offers actors of another kind on the same
socket, through `IAttoDeployTargetV1`.

Whoever can run programs as the user of the process can deploy, unless versions
must be [signed](#signed-versions). The directory of
the socket must be closed to other users, or the program does not start.

## Limits

- Loading an image needs the JIT. A NativeAOT host gets `E_UPGRADE_IMAGE`; for
  serial `int` actors it can use [native actor images](ACTOR_IMAGES_V1.md).
- `build-actor-image-v1` needs a normal build of the compiler and the .NET SDK. The
  natively compiled `oresnet` cannot make images.
- There is no control socket on Windows.
- The endpoint shares the carriers of `Shared` actors. Up to 6 processors there
  is one, so while such an actor computes without a pause, commands wait.
- State fields are `int`, `double`, `bool`, `String`, enums and `ActorRef`. An enum may hold
  the `ActorRef` of a general actor.
- An enum stores at most 1,024 values, counting every case and the enums inside it.
  The written-out definition of a message or state type has at most 65,536 characters.
- HTTP actors cannot have `upgrade from` or `downgrade to` blocks.

`ci/test-general-actor-upgrade.sh` compiles the versions and switches live
actors between them. Three of its programs are the ones atto-source.llvm uses.
It also compares a waiting actor with the shared rules of atto-common-source,
`upgrade_wait` and `upgrade_send`, as LLVM and Java do.

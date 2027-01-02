# Loading an upgraded actor into a running .NET program

A running program can replace the code of a live actor with a version that was
compiled after the program started. The new version is compiled ahead of time
into a small native library, an *actor image*. Loading it compiles nothing, so
this works in a NativeAOT program and with the JIT off.

```bash
bash scripts/build-actor-image.sh counter-v2.atto counter-v2.image \
  --upgrade-from counter-v1.atto
```

The command prints the image's SHA-256. With `--upgrade-from`, nothing is built
if a live actor of the older version could not become the new one.

```csharp
var v2 = await ActorImageV1.LoadAsync("counter-v2.image", expectedSha256);
var result = route.Upgrade(v2);   // or cohort.Stage(v2)
```

The actor keeps its address, mailbox, supervisor and state. Messages already in
its mailbox run on the new version. Loading can be refused, and so can the
upgrade; in both cases the actor carries on with its current version.

## What is in an image

`oresnet` checks the actor and writes C#. The C# compiler and .NET's own native
compiler turn that into machine code, with
[native/actor-image/System.cs](../native/actor-image/System.cs) in place of the
.NET class library. The result imports nothing and has no .NET runtime, garbage
collector or thread. The build fails if anything is imported.

An ordinary NativeAOT library was not used because each one carries a complete
.NET runtime with its own threads and cannot be unloaded. Loading .NET
assemblies was not used because it needs a JIT.

An image exports three C functions:

| Function | Purpose |
|---|---|
| `atto_net_actor_image_describe_v1` | the version's state, defaults, message protocol, supervisor contract and migration blocks |
| `atto_net_actor_image_receive_v1` | handle one message |
| `atto_net_actor_image_migrate_v1` | run one `upgrade from` or `downgrade to` block |

The last two are pure. The program copies the actor's state in, and stores what
comes back through the same checks as code linked into it. The image has nothing
to call back into. If its arithmetic fails, it returns a status, the program
throws the same type of exception as linked-in code, and nothing is stored.

A change to these functions or to the description needs a new version name in
the description's first line, so that an older program refuses the image.

## Trust

The program loads only bytes with the SHA-256 it was given, from a private copy,
so changing the file afterwards has no effect. The digest shows which image it
is, not that it is safe. An image is native code with the full authority of the
process. **Tenant code must not be loaded this way**; it belongs in a TenantVM.

## Unloading

A library stays loaded while a route, a cohort or your own code can still reach
its generation. The garbage collector unloads it after that. There is no manual
unload, so code cannot disappear under a live actor.

## Limits

- File reads and writes are asynchronous, but the operating system maps the
  library synchronously. Security software may scan a new library first, which
  took over two seconds on one busy Mac. Await `LoadAsync` before you
  touch any actor, and do not call it from an actor's turn.
- The actor profiles are the two that hosted dispatch supports now: an isolated
  actor whose one method adds one to an `int` field, and an actor with `int`
  state that receives `ActorMail<int>` and may have migration blocks.
- Linux and macOS only. Build the image on the same system and processor type as
  the program.
- There is no operator command yet that tells a running program to load an image.

`bash ci/test-actor-image.sh` builds images from the `Counter` versions that the
linked-in tests use, and runs those same tests on the loaded images, on the CLR
and in a NativeAOT program.

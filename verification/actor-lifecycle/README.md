# Single-turn actor lifecycle

Run `python3 verification/actor-lifecycle/check.py /path/to/oresnet --native` on Linux x64 with .NET 10 and a native toolchain. A developer build of `oresnet.dll` can be supplied in place of the compiler executable. Guests are built from compiler output, with no interpreter. Without `--native` both fixtures use managed execution. Renamed and arithmetic variants run as managed guests in both modes.

The paired actor-execution-durability/v1 fixtures add explicit supervision. Ordinary uses `under workers`, serial uses `with { supervisor = workers; }`. Variants swap spellings. A bare spawn, an unknown owner or a duplicate selection fails before emission. The compiler accepts a closed form through `check` and `emit-csharp`. It validates one ActorMail<int> receive, checked addition, one self output and stop, then a root that awaits readiness, sends one signed integer, unwraps one output, writes stdout and awaits termination. The statically linked trusted host provisions the workers supervisor, registers the application child through RegisterSupervisedActor, and runs one message through the tenant actor pump. It redeems the exact child ID, epoch and outcome from the reserved terminal CONTROL lane. Guest arithmetic receives only an integer. A single message cannot distinguish serial and concurrent dispatch.

The optional ATTO_LIFECYCLE_TRACE define records root observations on stderr. Readiness follows synchronous registration. The done observation follows the output write and checks the live count, native reservation and quota ledger. Physical termination can precede the root reading its reply. The root awaits the receive pump before reading the owned integer output. This probe does not establish general suspension, durable recovery or scalar-library CIL lowering.

## Serial counter

`counter.atto` keeps its count in `state { ... }` and updates it in a `handle_state` guard. `counter-plain-field.atto` is the same actor with a plain field, updated in the same guard. Both emit the same program. Naming the field directly, as `self.count`, is refused with `E_SEALED`: a serial actor uses `handle_state` like any other.

## Supervised sibling forwarding

The optional second spawn must use the same actor type, an explicit workers supervisor, a distinct local and its own READY observation. Each actor has one turn. The root sends the first result through a fresh mailbox copy after physical retirement of the first actor. Only the second reply reaches stdout. CONTROL notices are matched by actor ID and epoch independently of delivery order. Root trace events are `ready Concurrent` or `ready Serial` per actor, one `sent` per message, one `output`, then `done` for each awaited child.

Run the shared check.sh from atto-platform-conformance PR 2472, with its three adjacent .atto files, against a developer build of the compiler. The adapter expects Ores.Net.Runtime.dll next to oresnet.dll. Each positive is compiled into a fresh executable. The driver must provide a Linux x64 .NET 10 toolchain with Native AOT packs for native runs.

```sh
export ATTO_NET_COMPILER="$PWD/compiler/Ores.Net.Compiler/bin/Release/net10.0/oresnet.dll"
ATTO_NET_GUEST=managed sh /path/to/check.sh "$PWD/verification/actor-lifecycle/adapter.py"
ATTO_NET_GUEST=native sh /path/to/check.sh "$PWD/verification/actor-lifecycle/adapter.py"
```

The sibling fixture exercises root-mediated forwarding. It does not certify direct actor-to-actor addressing or overlapping receives.

## Hosted child budget

The launcher reads `ATTO_WORKERS_MAX_CHILDREN` before starting the group.
An absent setting retains the profile's existing bounds. Accept one ASCII
digit from 1 through 8. A malformed setting yields `E_SPAWN_POLICY` and
excess children yield `E_SPAWN_QUOTA`, both with exit 1 before readiness.
A serial counter consumes one slot across all turns. This policy cannot
increase compiler limits or supply a missing supervisor.

This is hosted behavior. Environment access, output and scheduling stay
outside portable core and alloc. No guest environment capability is granted.

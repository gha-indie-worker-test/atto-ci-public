# Event-sourced durable actors on LLVM

An event-sourced actor keeps every change as an event in SQLite, and comes back with the
same state after a crash. The source language, the stored format and the checks are shared
with atto-source.java, so either compiler can continue an actor that the other one ran.
The format is in atto-spec, `architecture/event-sourced-storage-v1.md`.

## Use

```sh
atto-llvm --event-sourced-actor-v1 bank_account.atto -o bank_account.ll
clang++ -std=c++17 -Isrc/main/cpp/oreslang/runtime host.cpp bank_account.ll -lsqlite3
```

The compiled file exports `atto_event_sourced_program_v1`. The host opens a store and
owns the actor:

```cpp
#include "EventSourcedActorV1.hpp"
using namespace atto::event_sourced_v1;
extern "C" const Program atto_event_sourced_program_v1;

Store store("bank.db", "tenant-a");
Actor actor(store, atto_event_sourced_program_v1, "account-42", epoch); // Recovers the state.
Reply reply = actor.submit("operation-1", command_bytes);
```

- `epoch` must be higher for each new owner. An owner that was replaced gets `Stale`.
- To retry, send the same operation ID with the same command. The reply then has
  `duplicate` set, and nothing is stored twice.
- After `OutcomeUnknown` the actor is stopped. Open it again with a higher epoch and retry.

`tests/event_sourced_actor_v1_host.cpp` is a complete host.

## How it is built

- `frontend/src/event_sourced.rs` reads and checks the source. It does not depend on LLVM.
- `src/event_sourced_native.rs` writes the LLVM code. The code allocates nothing.
- `EventSourcedStorageV1.hpp` has the encoding and the SQLite store.
- `EventSourcedActorV1.hpp` has recovery and the commit of one command.

## Limits

- These actors do not run on the actor runtime yet. `submit` blocks until the data is on
  disk, so do not call it on an actor's thread.
- A first start after a move between the two compilers replays all events. Later starts
  use the stored state.
- Tenant, actor and operation names are ASCII.
- Hex integers and strings with line breaks are refused. Java accepts them.
- Java refuses some `==` comparisons and `const` values that use an `int` from a field,
  such as `s.balance == c`. This compiler accepts them.

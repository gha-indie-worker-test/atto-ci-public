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

## On the actor runtime

`Actor` blocks its caller while it writes. `Service` in `EventSourcedServiceV1.hpp` runs
many actors on the runtime's pools instead:

```cpp
ActorId ada;
service.open(atto_event_sourced_program_v1, "account-42", epoch, on_open, ada);
service.submit(ada, "operation-1", command_bytes, on_reply);
```

- The actor decides on its own pool, and gives the thread back while storage writes. Other
  actors run during that time. The reply comes when the data is on disk.
- All disk work runs on one actor in another pool. The service starts no threads.
- An actor takes one command at a time. `submit` returns `Full` when its queue is full.
- `close` frees the lane for another actor, so open as many lanes as you need at once.
- If the runtime stops an actor during a write, the caller gets `OutcomeUnknown`. The
  runtime reports the actor as done only after the write has ended.

`tests/event_sourced_service_v1_host.cpp` shows how to set up the pools.

## How it is built

- `frontend/src/event_sourced.rs` reads and checks the source. It does not depend on LLVM.
- `src/event_sourced_native.rs` writes the LLVM code. The code allocates nothing.
- `EventSourcedStorageV1.hpp` has the encoding and the SQLite store.
- `EventSourcedActorV1.hpp` has recovery and the commit of one command.

## Limits

- Atto code cannot start or call these actors yet. A C++ host does it.
- All actors of a service share one disk queue, and each command is its own disk write.
- A first start after a move between the two compilers replays all events. Later starts
  use the stored state.
- Tenant, actor and operation names are ASCII.
- Hex integers and strings with line breaks are refused. Java accepts them.
- Java refuses some `==` comparisons and `const` values that use an `int` from a field,
  such as `s.balance == c`. This compiler accepts them.

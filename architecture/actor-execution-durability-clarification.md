# Actor execution and durability clarification

Status: owner-directed clarification, TARGET; AI-assisted (OpenAI ChatGPT). No new implementation evidence.

The existing chapter [22](../spec/22-concurrency-and-shared-ownership.md) already establishes concurrent ordinary actors and opt-in serial actors. Preserve it: `define actor Name as ... end` permits bounded concurrent receives and methods; `define serial actor Name as ... end` admits at most one live DATA receive, including suspension. Independent receiver methods remain subject to the existing concurrency and loan contract. Decision D4 separately caps the aggregate running carrier count at one for serial actors.

Execution mode, guest threading, placement, durability and TenantVM isolation are independent. A serial receive permit is logical, not OS-thread affinity. Concurrent permission is not a promise of physical parallelism on single-thread guests. Both modes retain explicit callable effects, ownership, cancellation and compiler-managed reclamation; sealed guest execution is AOT, never interpreted.

Durable checkpoint, hibernation, reactivation, migration and fork must preserve the declared mode and ownership/fencing invariants. Checkpoint at a proven safe boundary or use a separately verified continuation protocol; never serialize live native pointers or loans. A stale wake cannot release a new activation's permit. A fork has independent identity and ownership. No durability mechanism implies exactly-once external effects.

Workerd (https://github.com/cloudflare/workerd) is a reference for persistence, hibernation and capability bindings, not a mandate for serial execution. Fleet proposal #1060 is complementary; the earlier language specification proposal #57 has receive-only semantics already reflected in chapter 22. Apply the D4 carrier limit alongside those admission semantics.

Qualification: positive concurrent overlap on multithreaded profiles; one live serial DATA receive through suspension; independent methods subject to loan rules; stale wake rejection; checkpoint/recovery mode preservation; single-thread guest parity. All new evidence NOT_EXECUTED.

## Execution checks under decision D4

A parked serial receive retains its DATA slot and releases the carrier only after physical return. Independent methods may then run subject to state loans. An early wake cannot grant a second carrier. Terminal cleanup retains the invocation slot through physical retirement. Verify that another DATA receive remains queued throughout. Repeat on an ordinary actor with one eligible carrier and enough frame capacity. It must allow multiple live DATA invocations even though execution interleaves. These are qualification targets.

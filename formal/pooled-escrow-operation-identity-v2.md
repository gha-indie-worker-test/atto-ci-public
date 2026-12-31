# Pooled escrow operation identity v2 (candidate verification)

Refines the already integrated [pooled escrow retention v1](actor-pooled-escrow-retention-v1.md) and [allocator-independent ownership](../proposals/allocator-independent-actor-ownership-v1.md). This is an abstract host-reference verification extension, not a new guest ABI or normative allocator policy.

A logical allocation has an epoch that changes on reuse and a separate nonwrapping operation counter for each attempted transfer within that epoch. A completion requires the exact live escrow identity, authenticated source authority, and destination admission at one linearization point. An old attempt cannot settle a later prepare after abort, and the same operation number in a reused allocation cannot settle the new allocation. Exhaustion fails closed. Numeric tuples are not authority; the production scheduler must authenticate incarnation, slot and receipt provenance.

A successful commit consumes the reservation and publishes both ownership and mailbox entry. A full mailbox leaves escrow and its reservation unchanged; a subsequent abort recovers ownership according to the typed recovery contract, not by resurrecting an invalidated source place. No pending or published mailbox payload can be accessed via a stale source receipt. Scrub releases actor charge but retains physical pool charge until trim.

## Executed bounded model

- Run `node formal/check-pooled-escrow-operation-identity-v2.mjs`.
- Two actors, one unit extent, one mailbox entry per actor, competing unrelated mailbox occupancy, three allocation epochs and three operation identities per epoch.
- 400 states, 20800 action evaluations, 1404 accepted transitions; 864 stale epoch denials, 288 stale operation denials, 36 full-mailbox denials, 48 repeated-prepare transitions.
- Six injected wrong transitions detected: ignore-operation=216, ignore-epoch=216, reuse-operation=48, commit-full=36, abort-owner=72, refund-retained=96.
- Executed source blob `41f55385124575c514bba983b83599daecf164b9` in authoring JS runtime before and after Git readback (terminal console wrapper replaced by return of the result).

The model assumes atomic transitions, fixed actors, authenticated operations and actual scrub/trim when those events are declared. No actor restart, pins, frozen share, native threads, memory ordering, real payload or physical allocator in this slice. No compiled guest evidence. Exact-head hosted execution remains separate. Reuse of existing ledger and ownership contracts is required; no competing native implementation is introduced.


## Restart and pinned backing refinement

The second finite model checks that actor identity includes the incarnation, not just the numeric actor slot. STOP seals the old incarnation; a new incarnation can be admitted even while the old allocation is quarantined by a pin, but may neither use nor release that old allocation with its own authority. Exact old pin receipts remain valid for physical cleanup, while stale STOP, access and transfer completion are denied. The retiring extent cannot scrub or trim while a pin survives. After scrub the cache retains its physical charge.

Run `node formal/check-pooled-escrow-incarnation-v2.mjs`. Two actor slots, two incarnations each, one extent, two allocation epochs and bounded operation/pin sequences. Replayed exact Git blob `e6aebc18a7239677ac2a969bfce70e0734f8caca` in authoring JS runtime (terminal console wrapper replaced). 2,800 reachable states, 128 actions per state, 358,400 action evaluations, 8,344 accepted actions; 192 old-incarnation pin settlements, 96 restart transitions with quarantined pins, 3,232 stale STOP rejections. Seven mutation controls detected: stale STOP, stale access, stale release, early scrub, stale commit, wrong STOP owner, refund cached backing. All counts are abstract state/action instances, not independent real-world races. No real scheduler, native allocation or payload, atomic hardware execution, concurrent linearizability, FFI pin authenticity, per-incarnation quota implementation, or guest evidence is established. Mailbox occupancy is modeled as a single owned pending item; full mailbox and reservation accounting remain covered in the companion model. Neither model proves a concrete runtime. 

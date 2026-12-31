# P0: First-class state machines and typestate

Status: DRAFT / NOT_EXECUTED. Illustrative syntax, not adopted grammar. Contextual keywords preferred; reconcile existing canonical grammar and legacy work before readiness.

```atto
define machine Connection as
    state Disconnected;
    state Connected;
    initial Disconnected;
    transition Disconnected -> Connected on connect;
end
```

## Semantic obligations

Typed state payloads, initial state, exhaustive event handling, guarded transitions, hierarchical and orthogonal states, atomic transition commit, invariant preservation, durable schema migration. Reject illegal transitions and stale state capabilities; define reentrancy and suspension boundaries. Reconcile #271, #909, #960.

## Implementation contract

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects, deterministic resource cleanup and single/multithread guest parity. Lower through typed HIR and verified ownership IR; unsupported profiles fail closed. Specify cancellation, errors, resource budgets and capability requirements. No interpreter or runtime code generation requirement.

## Qualification

Require positive and negative compiled guest fixtures, exact compiler and artifact identity, independent semantic oracle, failure injection where applicable, formal safety obligations and explicitly scoped liveness assumptions. Record each backend separately as NOT_EXECUTED until actual evidence exists. Reconcile overlapping proposals before merge. No implementation claimed.

## Bounded hierarchical profile H1

Use the [actor behavioral contract](../language/actor-behavioral-state-machine-v1.md) for actor member syntax. The standalone sketch above supplies no alternate production grammar. Actor storage, actor placement, state hierarchy and TenantVM isolation remain separate. Ordinary actors remain concurrent. Each machine requires exclusive transition authority regardless of guest threading.

1. Validate unique stable node IDs, finite parent paths of depth at most eight, explicit initial leaves and same-region parent and target links. This profile permits a forest of regions with one active leaf each. Reject cross-region jumps, composite targets, history, unbounded internal event chains and unsupported profiles before execution.
2. Take one FIFO event and one immutable time and configuration snapshot. Walk each region by declaration order, leaf first. A disabled child permits parent fallback. Multiple enabled edges at the winning depth reject the entire turn. H1 admits only pure, total, nonblocking guards. A time threshold means now ≥ threshold.
3. For each winning edge compare the old and target paths. Exit the old suffix inside out and enter the new suffix outside in. A transition to the current leaf re-enters that leaf. An ignored region emits nothing. Declare ignored events explicitly in an exhaustive frontend. The reference treats missing edges as ignores.
4. Accumulate a bounded ordered action log. One accepted envelope advances the sequence once, including a fully ignored envelope. Check generation, sequence, log capacity, invariants and overflow before publication. Any failure retains the original configuration and queue head. An explicit supervisor decision may dead-letter an unrecoverable event. A timeout joins the same queue once. Reject backward time and leave time and timer unchanged on full admission.
5. Borrow each guard input read-only. Transition payload moves consume the unique owner at commit. No exclusive mutation during shared views, including shallow copies. Deep copies own independent data. End all transition loans before sending, suspending, releasing or migrating. Reject overlap across regions unless disjointness is proven. Carry execution, effect and capture information on every callable through typed HIR and ownership MIR. Verify that the optimized AOT control flow preserves abort cleanup and the precise commit boundary.

### Recovery and derived views

Authenticate actor, chart revision, schema, epoch, sequence and payload before decoding. A quiescent profile drains accepted mail. Persist application data and outbox with the active leaves. The two-region reference encodes only machine control state. Its 46 bytes contain schema and optional timer tag (one byte each), actor, epoch, sequence, logical time and deadline (five little-endian u64), then two little-endian u16 leaves. An absent deadline has zero payload. Schema 0 permits retired Idle tag 99 in region zero, mapped to 2 in schema 1. Reject unknown versions, illegal leaves, trailing data and overflow. A supervisor installs a validated candidate by atomically comparing the current actor, epoch and sequence and advancing the epoch. Fence every durable write, including writes from a resumed previous process. Recovery depends on an authoritative durable store.

Key graph updates by actor, generation and sequence. Reject gaps and replay. Rebuild from a committed snapshot on loss. Do not publish intermediate gate values. Compare incremental results with a full evaluation after each accepted input. See [host reference](https://github.com/atto-lang/atto-common-source/pull/543).

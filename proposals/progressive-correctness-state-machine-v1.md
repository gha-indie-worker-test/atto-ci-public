# Progressive correctness through state machines

Candidate extension to the [construction charter](correctness-by-construction-v1.md), [checked refinements](cbc-refinement-construction-v1.md), [consuming transitions](https://github.com/atto-lang/atto-spec/pull/593) and [actor sessions](https://github.com/atto-lang/atto-spec/pull/682). The declaration below is a proposed surface. The fixture assumes nominal payload types supplied by the enclosing module. No grammar change or backend support is implied.

```atto
define state_machine Order as
    initial state Pending { Cart cart; }
    state Paid { Cart cart; PaymentReceipt receipt; }
    terminal state Shipped { PaymentReceipt receipt; TrackingNumber tracking; }
    terminal state Cancelled { CancellationReason reason; }

    transition Pending -> Paid;
    transition Pending -> Cancelled;
    transition Paid -> Shipped;
end
```

An order with a receipt is representable as data. That alone cannot establish that this order was paid. Separate an inspectable snapshot from the unique right to advance the live order. Sending a snapshot never sends that right.

## Five guarantees

| Guarantee | Rule for Order | Negative witness |
| --- | --- | --- |
| Representation | Lower states to a closed nominal sum. Require exhaustive match with variant-specific access. A guarded arm alone cannot establish coverage. | Reading tracking from Paid or omitting Cancelled fails analysis. |
| Construction | Only the initial factory can start a fresh identity. Validate all payload fields, refinements and cross-field relations before publication. | A raw Paid record, default value, reflected constructor or decoded tag cannot mint a live order. |
| Transition | Consume one current owner, follow one declared edge and return a fresh owner. Terminal states have no outgoing edges. | Pending to Shipped, cancellation after payment and reuse of a moved owner fail. |
| Capability | Require the owner and any edge-specific authority. The application binds payment, cancellation and dispatch to separate scoped grants. | A dispatch grant cannot authorize payment. An expired grant or grant for another order fails at commit. |
| Verification | Require evidence of the preceding rules at each admission point. Preserve runtime checks for changing facts. | A declaration, solver timeout or stale certificate cannot establish payment. |

## Consuming an order

Use `take!` for the consuming formal and at the call site. These example signatures omit application-specific grants. The transition names are illustrative.

```atto
fnc pay(take! Order<Pending> pending, PaymentReceipt receipt)
    -> Result<Order<Paid>, PaymentFailure>;

const result = pay(take! pending, receipt);
```

The caller loses access to `pending` at the call on both outcomes. Success returns the paid owner. A recoverable `PaymentFailure` must carry the pending owner and error. Retry uses the returned owner. Propagating the failure with `?` requires a compatible ownership transfer.

## Declaration and lowering

1. Resolve one initial state, unique state and field names per scope, known endpoints and a unique edge per ordered pair in v1. Reject outgoing terminal edges, unreachable states and nonterminal dead ends. Cycles are legal. No inference of progress from reachability. Treat the new words contextually.
2. Expose opaque state-indexed owners and read-only views. Derive one consuming interface per edge, with parameters for new fields. Explicitly map retained fields by identity and type. Require a disposition for fields left behind, including any linear obligations. A paid order moves its cart forward and adds a validated receipt bound to that order. Shipping retains the receipt, supplies tracking and must dispose of the cart lawfully. No implicit clone or generic public setter.
3. In shared typed IR record machine identity, source and destination, field moves, outstanding obligations, required capability scope, effects and source spans. Check before type erasure. A statically known wrong edge is an error. A dynamic snapshot must first be narrowed against the authoritative owner. Matching a view grants no mutation rights.
4. Stage fallible work before consuming fields. On a recoverable rejection return the **same logical source owner** and typed error through the failure branch. The original variable remains moved. On success return only the successor. Every exit including early return, throw!, raise!, panic! and cancellation must transfer or discharge linear duties through a checked recovery path. Reject a lowering that could abandon an obligation. Affine ownership alone does not require eventual completion.
5. Restore through a separate trusted operation that validates schema, payload and durable identity, reconciles the current generation and fences old owners. Never infer history from payload validity. FFI, reflection, hot upgrades and decoding use the same construction checks. Authenticate and authorize recovery independently.

## Actor and distributed boundary

Run preparation outside non-suspending critical sections. In the sealed writer recheck the current identity, incarnation, generation, edge and live grant before publishing one complete state. Use checked generation increments and fail closed on exhaustion. Readers see an old or new complete snapshot. Register only after initial construction succeeds. Preserve independent supervisor and child lifetimes.

Use Theatre for placement and supervision, Ensemble for membership and Proxy actors for transport. Isolated recipients reconstruct independent data. A protocol message carries machine/schema version, session, incarnation, expected revision and operation ID. Reject incompatible versions and stale owners. Bind a deduplication record to the authorized caller and request content. A retry can recover a prior outcome without applying the edge twice. Persist the transition, deduplication record and outbox together where durability is promised. An uncertain external payment requires reconciliation before retry. A timeout alone cannot restore the old owner. No exactly-once external effect or unconditional liveness guarantee.

## Progressive verification and rollout

Ordinary builds always enforce the safe baseline. A known contradiction rejects. An unknown decidable runtime predicate needs an explicit checked boundary with a typed failure. Strict proof obligations reject unknown, timeout, unsupported and invalidated evidence. External facts still need live validation. Bind evidence to typed IR, assumptions, target arithmetic and checker version. Invalidate on mutation, alias exposure or incompatible upgrade. Erase static brands and phantom states only after checking. A dynamic sum may need a tag, a distributed owner needs fencing, and a live grant needs authorization.

| Stage | Shared work | Admission test |
| --- | --- | --- |
| P0 | Closed ADTs, distinct identities, definite initialization, validated factories, consuming owners | Exhaustive valid match, missing and shadowed arms, crossed IDs, partial publication, wrong edge and use after move |
| P1 | Flow refinements, const shapes, quantity kinds, effects, linear duties | Checked range and shape boundaries, wrong unit kind, stale mutable proof, suspension in critical writer, leaked obligation |
| P2 | Machine declarations, session direction, contracts, shared verification IR | Reject malformed graph, incompatible peer action, unproved strict postcondition and stale evidence |
| P3 | Proof-carrying collections and distributed recovery | Mutate sorted data, replay old generation, crash at publication, recover ambiguous outcome |

Keep allocation-free primitives in core, owned validated collections in alloc and external authority, resources and sessions in std. Mini can implement static checks without embedding solvers or domain libraries.

Run `node --test tests/progressive-correctness-state-machine-v1.test.mjs`. The finite reference reads the declaration and checks the graph against an independent transition table. It models local admission only. For every applicable atto-source.* target, record positive guest results, semantic diagnostic and absent artifact for static negatives, and unchanged state for runtime negatives. Bind results to fixture and exact compiler revisions. Unsupported syntax, host tests and empty CI runs cannot count as guest passes.

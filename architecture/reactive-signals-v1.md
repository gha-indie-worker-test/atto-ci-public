# Reactive signals v1

Design target for Atto standard libraries. No new grammar. A host implementation
can qualify individual cases only for its host. Guest support requires compiled
Atto fixtures on each target, including separate AOT evidence where claimed.

## A current value

Signal<T> owns one initialized value. A read establishes a dependency only
inside an active synchronous tracking frame. get tracks, peek and version do
not. For owned noncopyable data use a scoped read borrow or explicit owned
snapshot. No implicit deep clone or reference escaping a borrow. A read_only
view cannot write or upgrade. A write_only view exposes only set. update and
replace require both authorities because they reveal the previous value.

Start at version zero. Same-value writes do nothing. For floating point all NaNs
compare alike and signed zeroes differ. Use exact typed equality for scalars
and stable identity for reference values. Mutating the inside of a referenced
object does not publish a new value. Other payloads require an explicit pure
equivalence policy. On exhaustion fail before mutation, never wrap. Each
distinct set advances the version even inside a batch. replace returns the old
value. update evaluates a synchronous pure transform before publishing.

## Propagation

Computed<T> is lazy, pure and memoized. Track the reads actually performed.
Replace dependencies only on successful evaluation. Refresh inputs before
consuming a cached value. Equal computed results suppress downstream work.
Reject cycles and writes during evaluation. Failed refreshes propagate the
error and must permit retry. Never report the old cache as a successful refresh.

Effects run initially and subsequently in registration order after the outermost
synchronous batch. A batch delays notification, has read-your-writes semantics
and does not roll back on error. Refresh a diamond consistently before each
effect. Queue writes by effects for subsequent notification rounds. Bound
feedback (100 rounds in the JS profile) and surface an explicit loop error.
A subscriber gets the current value immediately and tracks only its source.
Run cleanup untracked before rerun and on disposal. Disposal is idempotent,
removes queued callbacks and never reattaches an in-flight effect. Dispose
scope children in reverse registration order, continuing after cleanup errors.

## Asynchronous observation

wait_until takes a synchronous Boolean predicate and returns a Future of the
matching snapshot for transferable values. Registration and initial observation
must have no wakeup gap. At registration check the current value, then sample
at propagation boundaries. A transient true value inside a later batch may be
missed. Use a channel for every transition. Resolve, predicate failure and
cancellation compete for exactly one terminal state. Detach all registrations
on every terminal path, including scope shutdown and cancellation of a losing
select arm. Never hold a borrow or lock across suspension. A predicate failure
must not interrupt unrelated observers.

## Actor ownership and replication

A graph belongs to one owner by default. Sealed state still requires
handle_state and critical-read or critical-write. Cache maintenance cannot
race concurrent readers. Publish effects only after releasing exclusive access.
Capture an owned snapshot or reenter through the authorized state API.
On actor teardown dispose owned scopes. A surviving child owns its own graph.
Never send graph handles, captured references or shared guest backing between
isolated actors. ReplicatedSignal uses existing Proxy routing and Ensemble
subscriptions. Copy or reconstruct snapshots independently. Fence by authorized
source identity and incarnation, reject stale or duplicate versions, resync
gaps from an authoritative snapshot. Replica freshness is local. No implied
distributed transaction or simultaneous observation across actors.

## Implementation stages

1. core.reactive exposes read/write contracts and bounded caller-provided
   storage. Preflight capacity before changing links. Atto Mini opt-in only.
2. alloc.reactive owns dynamic graphs, subscriptions, projected SignalView
   values and ReactiveScope. Reclaim unreachable graph edges deterministically.
3. std.reactive integrates waits, changes streams with explicit coalescing,
   and AsyncComputed with cancellation and stale-generation suppression.
   Add actor adapters, browser DOM and native widget bindings above this layer.
4. Qualify replicated snapshots, then optional static graph extraction, fusion
   and bounded allocation against the same traces with optimizations disabled.
   Preserve errors, ownership, equality cutoff, cleanup and observable order.

## Acceptance

Use [the trace manifest](../conformance/reactive-signals-v1.json). Record actual
observations, backend, mode, exact source revision and executed commands.
Keep host and guest results separate. Prove bounded graph capacity, single
waiter completion and absence of lost wakeups under the target synchronization
model before claiming concurrent or hard real-time support.

## Failure recovery and bounded transactions

A failed refresh keeps its previous dependency edges and stays dirty. Each
later write to a retained dependency must reach the downstream observers,
including through dirty intermediate nodes. Deduplicate visits per write.
An update transform cannot publish a nested write. A computed evaluation
cannot install a new effect. Reject either before observable side effects.

The optional static graph profile uses caller-owned storage and an append-only
DAG. Derivations may refer only to previously constructed nodes in this graph.
A handle expires with the graph. A binary operation using the same input twice
consumes one dependency edge. Reject missing capacity before evaluating or
installing an operation. A fixed-storage implementation may evaluate eagerly
at commit when all callbacks are pure and the profile specifies eager errors.

A transaction stages source writes in order. Advance each source version once
per distinct successive value. Evaluate affected derived nodes once in
topological order against the final staged inputs. Advance derived versions
only for changed results. Publish inside a single-owner turn. Any invalid
target, arithmetic error or version exhaustion discards the entire stage.
This is a separate operation from batch, which has no rollback guarantee.
Do not infer concurrent reader safety from single-owner publication.

For exhaustive bounded testing start x at zero. Observe the diamond
2*x + 3*x with derived version zero. Enumerate all 4^6 histories of six
writes from {0,1,2,3}, grouped into three consecutive pairs. At every commit
expect five times the last write of the pair. The derived version counts
changes between committed results, including the initial zero as baseline.
This covers 12,288 observations. It establishes no unbounded proof.

The compiled scalar callback fixture and the native graph are intermediate
evidence. To count a guest case the Atto program must itself construct and
operate the signal through the relevant public API.

## Canonical hosted signal guest

Use [reactive-main.atto](../conformance/reactive-main.atto) unchanged. Both
Computed and Effect receive zero-argument lambdas written with `|| ->`.
The update transform receives one argument with `|n| ->`. In these positions
reject `() ->` and incorrect arities before producing an artifact.

The observable result comes from the destination cell. The initial effect
writes 20. Setting the source to 20 publishes 40. Incrementing it by one
publishes 42. Running the hosted program must return 42. Do not infer
full generic signal support from this integer case.

The [variant matrix](../conformance/reactive-variants-v1.json) consists of
independent changes to the original fixture. Apply each pair once in order.
Every search string must occur exactly once. Reject the test setup on an
ambiguous or missing match. For rejection cases require a compiler diagnostic
and no output artifact. For positive cases execute a fresh artifact and
compare the result. Record backend, compiler revision, fixture and build
mode separately from this target registry. A skipped case has no verdict.

## Conditional dependency guest

[The switch fixture](../conformance/reactive-switch.atto) uses a Boolean
selector and two integer signals. The effect first copies 12, then 35 when
the selector changes. Writing 80 to the inactive input leaves the sink
unchanged. Incrementing the selected input by seven produces 42.

Apply the [switch variants](../conformance/reactive-switch-variants-v1.json)
independently using the same substitution rules as the canonical guest.
The inactive test writes 9 directly to the sink before changing an inactive
input. Replaying the effect unconditionally would overwrite 9 with 35.
The active test leaves the selector true, making 80 the final result.
An integer cannot substitute for a Boolean, including zero or one.
Views preserve their payload type and access restrictions.

These examples measure observable effects. They cannot establish the absence
of redundant internal computation, support for arbitrary payload types, or
the ability to reclaim a dynamic graph.

## Chained computations and independent effects

[The multi-effect guest](../conformance/reactive-multi.atto) starts at 2.
The first effect publishes 4 and the second publishes 12. A write of 7 must
settle both computations before the next statement observes the sinks.
The first sink then holds 14 and the second holds 42.

Apply the [multi-effect variants](../conformance/reactive-multi-variants-v1.json)
independently. The equal-write cases override both sinks, then repeat the
source write. The overrides must survive. The zero-factor cases change the
source while keeping only the second computation equal. The first sink
must advance to 14 while the second retains 11. Compare each computation
with its previous result, independently of the sink's current value.

The bounded compiler profile admits topologically ordered products and
selectors over signals or computed values, followed by effects with distinct terminal
sinks. Each computed leaf must be observed before writes or return.
A sink cannot also be a graph input, including through a view. These
restrictions describe the tested subset. They do not establish scheduling
or cycle handling for arbitrary dynamic effect graphs.

## Diamond propagation, batching and disposal

[The diamond guest](../conformance/reactive-diamond.atto) derives twice and
five times the same input, then adds the two results. Its initial observation
is 7. The nested update reads the preceding write of 3 and produces 6.
The outer batch writes 9 to the destination before flushing. At the outer
boundary the observer must see 12 + 30 and overwrite 9 with 42. Disposing
the effect leaves 42 intact when the input subsequently becomes 8.

The [diamond variants](../conformance/reactive-diamond-variants-v1.json)
apply independently. Disposing a queued observer inside the batch preserves
9. Repeating disposal is safe. An explicit read of the computed after
disposal still returns 56. An intermediate value that would overflow a
product must never be evaluated if overwritten before a read or flush.
An unobserved result after disposal must also remain lazy. Arithmetic in
a source update itself remains checked at the point of the write.

This bounded profile accepts sums of two readable integer cells or
computations. It accepts up to 32 nested synchronous `batch(|| -> { ... })`
calls containing mutations, disposal and other batches. Only an effect
handle admits `.dispose()`. The compiler can determine the order of
computations and lifetimes statically for this straight-line subset.

## Conditional reads of computed values

[The branch guest](../conformance/reactive-branch.atto) tests
`Computed<bool>(|| -> reader.get() eq 0)` over a readable integer signal.
The Boolean result is read-only. It selects between two computed integers.
Only the selected arm is required unless another observer or explicit read
requires the other value. A shared ancestor must remain available to either
arm. Changing arms replaces dependencies even when the selected value
remains equal and no effect runs.

Initially the left result is 20. Evaluating the right product would overflow.
The batch sets the left input to a value that would also overflow, switches
to the right and repairs its input. On exit the right result must be 42.
Reading the old branch before deciding which value is needed would fail.
Selecting the unrepaired left branch later must report overflow.

Apply the [branch variants](../conformance/reactive-branch-variants-v1.json)
independently. They cover a nested selector, a shared ancestor, an additional
observer and a switch between equal results followed by a new write. The
bounded compiler accepts integer signal equality against a literal as a
Boolean predicate. It still requires an acyclic declaration order. Passing
these cases establishes the observable selection behavior, without measuring
the number of internal refreshes.

In the JS host runtime a scope accepts only readable signal handles issued
by its own scheduler for scoped subscriptions and waits. A write-only view,
a foreign handle or a fabricated object fails with `E_REACTIVE_OWNER` before
registration. Scope teardown removes queued work and cancels pending waits.
This host check does not establish actor isolation or compiler borrow safety.

## Typed views and string equality

[The typed text guest](../conformance/reactive-text.atto) uses optional
binding annotations. A declared type must match the initializer's payload
and authority exactly. A read-only view cannot regain write access by
declaring it as a Signal. A write-only view cannot read, update or act as
an equality predicate's input. Computed and Effect handles remain distinct.
Local handles in this compiled profile cannot escape main.

The bounded compiler accepts Signal<string> with quoted literals, writes
through a full signal or write-only view, and comparisons of readable
signals against a literal of the same type. Text compares by exact decoded
value, without normalization or case folding. The limit is 4,096 UTF-8
bytes after decoding. The shared escape subset covers newline, carriage
return, tab, backslash and quotes. The compiler may represent these closed
values with per-program indices. A string index must never be readable as
an integer. Dynamic strings remain outside this subset.

Apply the [text variants](../conformance/reactive-text-variants-v1.json)
independently. A second identical write must leave an intervening manual
sink value intact. Reject mismatched annotations, payloads, impure
predicates and invalid capability use before emitting a guest.

## Equality and failed refreshes in the JS host

The optional host argument `{equals}` on signal and computed takes a pure
synchronous Boolean comparator. The default is Object.is. Comparator reads
are untracked and writes in the same scheduler fail. An equal result keeps
the previous representative and version, while successful evaluation
accepts the newly read dependencies. A failed evaluation, comparator or
version check preserves the prior value, version and dependency set.
The failed read propagates an error and can be retried.

The JS host defaults to 128 nested refreshes and Number.MAX_SAFE_INTEGER
as the version limit. A runtime can select maxDepth from 1 through 256 and
a positive safe integer maxVersion. Bounds apply to each runtime separately.

Run `z3 conformance/reactive-publication-v1.smt2` from the specification
root. The [one-step model](../conformance/reactive-publication-v1.smt2)
expects unsat for a violation, then sat for three valid witnesses and
an unchecked-wrap control. It abstracts values and dependency sets as
bit vectors. It does not prove implementation equivalence, purity or
concurrent behavior. JS tests separately compare 1,024 five-step histories
with an independent model of version exhaustion and failed comparisons.

## Nested reactive lifetimes

[The scope guest](../conformance/reactive-scope.atto) creates a root with
`ReactiveScope()`, children with `.child()` and subscriptions with
`.effect(|| -> { ... })`. The optional type annotation for a scope is
`ReactiveScope`. A child belongs to exactly one parent. The compiled subset
allows earlier local declarations as parents and no escaping handles.

Disposing a scope immediately closes its subtree to registration. Remove
pending callbacks even inside an outer batch. Child disposal leaves peers,
unowned effects and shared input values live. Parent disposal closes every
descendant. Repeated disposal of a scope or an effect has no further effect.
Register a disposer before running its initial callback. If that callback
closes its owner, run any cleanup it returns once and never reschedule it.
Host teardown cancels outstanding scoped waits and continues through siblings
after cleanup failures. A child scope is a resource owner within a scheduler.
It does not imply that a supervised actor dies with its supervisor.

Apply the [scope variants](../conformance/reactive-scope-variants-v1.json)
independently. The initial value in both sinks is 4. The batch queues 10
and manually stores 42 in the first sink. Closing the intermediate child
must preserve 42 while the sibling advances to 10 and then 12. Closing
the root instead preserves 4 in the sibling. An unowned effect still runs.

The bounded compiler can remove future observer operations using scope
ancestry known at compile time. This optimization requires the same
observable cancellation and registration errors as the dynamic runtime.

## Native payload storage experiment

A fixed-capacity, single-owner arena may expose separate read and write
handles. Validate arena identity, slot, generation and liveness on each use.
A release during a read invalidates new access immediately and defers payload
destruction until the final active read ends. Reject conflicting writes
before consuming a replacement. Retire a slot on generation exhaustion.

The C++ host experiment requires the arena to outlive its handles and the
visitor to keep the borrowed reference local. A const reference to a payload
does not make referenced data transitively immutable. A future Atto lowering
must prove non-escape and enforce appropriate ownership of the pointee.
Host tests do not qualify generic guest payloads or concurrent access.

## Scoped signal reads

In a Boolean computed expression, a readable raw signal of type string,
int or bool supports `reader.with_read(|s| -> s eq "listo ✓")` with a
literal of the matching type. The parameter is local to the projection.
Only the Boolean result can leave the read. The read tracks the source
exactly like `reader.get() eq "listo ✓"` and ends before publication.
A write-only view cannot read. For Boolean results reject any other body, including captures,
mutation, suspension and returning the parameter itself.

This closed form can lower directly to equality. Native text may borrow
immutable program bytes for the life of each invocation. This does not
provide general callback lifetime inference or dynamically owned strings.
Apply the [scoped read variants](../conformance/reactive-loan-variants-v1.json)
to [the fixture](../conformance/reactive-loan.atto) with baseline result 42.

### Checked integer projections

A `Computed<int>` may project a readable raw `Signal<int>` or its read
view with `reader.with_read(|n| -> n + 21)` or `reader.with_read(|n| -> n * 2)`.
The left operand must be the sole callback parameter. The right operand
must be one nonnegative signed 64-bit integer literal. Only the resulting
integer leaves the read. Reject direct returns of the parameter, captures,
calls, additional operators, writes and suspension.

Apply the same tracking, demand and batching rules as for ordinary computed
arithmetic. A demanded overflow must fail before publishing a result.
Inactive arms, disposed observers with no remaining demand and intermediate
batched values must not trigger arithmetic. The [projection fixture](../conformance/reactive-projection.atto)
returns 42. Apply the [projection variants](../conformance/reactive-projection-variants-v1.json)
independently to that fixture.

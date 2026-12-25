# Design patterns in the AttoLang playground

68 independent teaching programs, organized by paradigm, including all 23 GoF patterns. Use the **Design patterns** groups in the /play/ program picker. Select a program, read its intent, then compile or execute it manually with the pinned browser compiler.

**Unverified** means no blanket browser or cross-backend qualification is claimed. The intended return/stdout are learning oracles, not execution receipts. The canonical [pattern catalog](../pattern-catalog.json) records the expected results, pinned compiler baseline and exact native/backend candidate source blobs. Its tests probe every source and require previously executed guests to keep executing; structured rejections remain NOT_QUALIFIED. Successful Node guests do not alone qualify programs for the executable showcase. AOP examples use explicit wrappers and composition, not native aspect weaving. Architecture and concurrency examples are bounded teaching models, not production infrastructure.

## OOP — creational

- [Singleton](../examples/patterns/singleton.atto) — One explicitly scoped configuration instance, passed to clients; no unsafe process-global state. Intended return: `42`; stdout: `""`.
- [Factory Method](../examples/patterns/factory-method.atto) — Creator delegates construction to a specialized creator. Intended return: `42`; stdout: `""`.
- [Abstract Factory](../examples/patterns/abstract-factory.atto) — Create a coherent family of related components. Intended return: `42`; stdout: `""`.
- [Builder](../examples/patterns/builder.atto) — Accumulate construction parameters before creating the product. Intended return: `42`; stdout: `""`.
- [Prototype](../examples/patterns/prototype.atto) — Copy a configured flat object before making independent changes through an exclusive loan. Intended return: `42`; stdout: `""`.

## OOP — structural

- [Adapter](../examples/patterns/adapter.atto) — Translate an existing service into a client's expected interface. Intended return: `42`; stdout: `""`.
- [Bridge](../examples/patterns/bridge.atto) — Separate abstraction from implementation behind a contract. Intended return: `42`; stdout: `""`.
- [Composite](../examples/patterns/composite.atto) — Treat leaf and compound values uniformly through a common component interface. Intended return: `42`; stdout: `""`.
- [Decorator](../examples/patterns/decorator.atto) — Wrap a component to extend behavior without changing it. Intended return: `42`; stdout: `""`.
- [Facade](../examples/patterns/facade.atto) — Expose a single operation over multiple subsystem steps. Intended return: `42`; stdout: `""`.
- [Flyweight](../examples/patterns/flyweight.atto) — Reuse immutable intrinsic state and supply extrinsic state per use. Intended return: `42`; stdout: `""`.
- [Proxy](../examples/patterns/proxy.atto) — Gate access to a real service through a stand-in. Intended return: `42`; stdout: `""`.

## OOP — behavioral

- [Chain of Responsibility](../examples/patterns/chain-of-responsibility.atto) — Try ordered handlers; each can decline and let the next handle the request. Intended return: `42`; stdout: `""`.
- [Command](../examples/patterns/command.atto) — Represent a request as a value with a separate executor. Intended return: `42`; stdout: `""`.
- [Interpreter](../examples/patterns/interpreter.atto) — Interpret a small expression language using explicit operation tags. Intended return: `42`; stdout: `""`.
- [Iterator](../examples/patterns/iterator.atto) — Traverse a sequence through its generator interface without exposing storage. Intended return: `42`; stdout: `""`.
- [Mediator](../examples/patterns/mediator.atto) — Route communication through a mediator rather than direct peer references. Intended return: `42`; stdout: `""`.
- [Memento](../examples/patterns/memento.atto) — Capture state in a snapshot and restore it after an edit. Intended return: `42`; stdout: `""`.
- [Observer](../examples/patterns/observer.atto) — Subject publishes the same change to two explicitly registered observer roles. Intended return: `42`; stdout: `""`.
- [State](../examples/patterns/state.atto) — Dispatch behavior according to the current explicit state. Intended return: `42`; stdout: `""`.
- [Strategy](../examples/patterns/strategy.atto) — Select an interchangeable algorithm through a strategy interface. Intended return: `42`; stdout: `""`.
- [Template Method](../examples/patterns/template-method.atto) — Keep algorithm ordering fixed while a hook supplies a variable step. Intended return: `42`; stdout: `""`.
- [Visitor](../examples/patterns/visitor.atto) — Double dispatch: an element accepts a visitor which performs the operation. Intended return: `42`; stdout: `""`.
- [Command — interface dispatch](../examples/patterns/command-interface.atto) — A request is a first-class object; execute and undo are inverse operations over a receiver value. Intended return: `42`; stdout: `""`.
- [Observer — subject with registered observers](../examples/patterns/observer-subject.atto) — A publisher notifies two independently supplied observers through a shared contract; this bounded example uses constructor registration. Intended return: `42`; stdout: `""`.
- [Visitor — multiple element types](../examples/patterns/visitor-multi-element.atto) — Elements accept a visitor and dispatch to their own visitor method; a second operation can be added without changing elements. Intended return: `42`; stdout: `""`.

## Functional programming

- [Function composition](../examples/patterns/function-composition.atto) — Combine independent transformations in a fixed pipeline. Intended return: `42`; stdout: `""`.
- [Higher-order function](../examples/patterns/higher-order-function.atto) — Pass behavior as a typed callable (advanced callable syntax may be unsupported). Intended return: `42`; stdout: `""`.
- [Closure](../examples/patterns/closure.atto) — Capture immutable context in a local callable. Intended return: `42`; stdout: `""`.
- [Currying / partial application](../examples/patterns/currying.atto) — Fix one argument in a local closure before supplying the other. Intended return: `42`; stdout: `""`.
- [Functor (Option map)](../examples/patterns/functor.atto) — Lift a pure transform over an optional value without changing its structure. Intended return: `42`; stdout: `""`.
- [Applicative (Option lift2)](../examples/patterns/applicative.atto) — Combine independent optional inputs; absence prevents the combination. Intended return: `42`; stdout: `""`.
- [Monad (Option bind)](../examples/patterns/monad.atto) — Sequence dependent computations with short-circuiting absence. Intended return: `42`; stdout: `""`.
- [Lens](../examples/patterns/lens.atto) — A paired getter/setter updates an immutable data product. Intended return: `42`; stdout: `""`.
- [Continuation / CPS](../examples/patterns/continuation.atto) — Make the remaining computation explicit using a continuation callable. Intended return: `42`; stdout: `""`.
- [Fold](../examples/patterns/fold.atto) — Reduce a finite sequence recursively into an accumulated result. Intended return: `42`; stdout: `""`.
- [Unfold](../examples/patterns/unfold.atto) — Generate successive states from a seed until termination. Intended return: `42`; stdout: `""`.
- [Memoization](../examples/patterns/memoization.atto) — Reuse a previously computed pure result for the same key. Intended return: `42`; stdout: `""`.

## Data-oriented programming

- [Separate code from data](../examples/patterns/separate-code-data.atto) — A record represents facts while a standalone function interprets them. Intended return: `42`; stdout: `""`.
- [Immutable data + pure transformations](../examples/patterns/immutable-transform.atto) — Return a new value while keeping the original intact. Intended return: `42`; stdout: `""`.
- [Schema as data / data contracts](../examples/patterns/schema-as-data.atto) — Represent a numeric field contract as data and validate input at the boundary. Intended return: `42`; stdout: `""`.
- [Array of structs (AoS)](../examples/patterns/array-of-structs.atto) — Explicit fixed-size AOS particle layout; no measured performance or general array claim. Intended return: `42`; stdout: `""`.
- [Struct of arrays (SoA)](../examples/patterns/struct-of-arrays.atto) — Explicit fixed-size SOA particle layout; no measured performance or general array claim. Intended return: `42`; stdout: `""`.
- [Array of structures of arrays (AoSoA)](../examples/patterns/array-of-struct-of-arrays.atto) — Explicit fixed-size AoSoA(4) layout with a logical tail in a second block; no performance claim. Intended return: `42`; stdout: `""`.
- [Entity component system (ECS)](../examples/patterns/entity-component-system.atto) — Join component columns by entity index in a separate system. Intended return: `42`; stdout: `""`.
- [Data transformation pipeline](../examples/patterns/data-pipeline.atto) — Apply staged filter/transform/reduce logic without object inheritance. Intended return: `42`; stdout: `""`.

## Aspect-oriented programming

- [Spectator](../examples/patterns/spectator.atto) — Observe an operation without changing its returned result; explicit advice wrapper, not weaving. Intended return: `42`; stdout: `""`.
- [Regulator](../examples/patterns/regulator.atto) — Enforce a constraint before invoking the core operation. Intended return: `42`; stdout: `""`.
- [Patch](../examples/patterns/patch.atto) — Wrap an existing operation with compatibility correction without changing its implementation. Intended return: `42`; stdout: `""`.
- [Extension](../examples/patterns/extension.atto) — Add a secondary operation around an unchanged core result. Intended return: `42`; stdout: `""`.
- [Heterarchical design](../examples/patterns/heterarchical-design.atto) — Compose independent cross-cutting concerns without an inheritance hierarchy. Intended return: `42`; stdout: `""`.
- [Logging aspect](../examples/patterns/logging-aspect.atto) — Explicit before/after wrapper illustrates logging advice; no native aspect weaving claimed. Intended return: `42`; stdout: `"begin\nend\n"`.
- [Transaction aspect](../examples/patterns/transaction-aspect.atto) — Model commit/rollback with a pure snapshot; no actual database transaction. Intended return: `42`; stdout: `""`.
- [Authorization aspect](../examples/patterns/authorization-aspect.atto) — Check a supplied permission before invoking a domain operation. Intended return: `42`; stdout: `""`.
- [Caching aspect](../examples/patterns/caching-aspect.atto) — Reuse a cache entry around a pure operation without changing its result. Intended return: `42`; stdout: `""`.

## Architecture and domain patterns

- [Repository](../examples/patterns/repository.atto) — Use a collection-like abstraction to query a domain value; in-memory illustration. Intended return: `42`; stdout: `""`.
- [Unit of Work](../examples/patterns/unit-of-work.atto) — Stage related changes, then commit them together in a bounded model. Intended return: `42`; stdout: `""`.
- [CQRS](../examples/patterns/cqrs.atto) — Keep the command that changes state separate from the read projection. Intended return: `42`; stdout: `""`.
- [Event Sourcing](../examples/patterns/event-sourcing.atto) — Reconstruct a projection by replaying immutable event deltas in order. Intended return: `42`; stdout: `""`.
- [Saga / Process Manager](../examples/patterns/saga.atto) — Model compensating a completed step when a later step fails. Intended return: `42`; stdout: `""`.
- [Dependency injection](../examples/patterns/dependency-injection.atto) — Supply a dependency at the boundary instead of hiding construction in the client. Intended return: `42`; stdout: `""`.
- [Ports and adapters](../examples/patterns/ports-adapters.atto) — Define a domain port and provide an in-memory adapter. Intended return: `42`; stdout: `""`.

## Concurrency and messaging models

- [Publish / subscribe](../examples/patterns/publish-subscribe.atto) — Fan out a topic event to independently selected subscribers (synchronous model). Intended return: `42`; stdout: `""`.
- [Producer / consumer](../examples/patterns/producer-consumer.atto) — Pass a bounded produced value to its consumer; no concurrency claim. Intended return: `42`; stdout: `""`.
- [Supervision / restart policy](../examples/patterns/supervision.atto) — Model bounded restart decisions as data; not a live actor supervisor. Intended return: `42`; stdout: `""`.
- [Backpressure](../examples/patterns/backpressure.atto) — Model refusing new work at a bounded queue capacity rather than silently dropping it. Intended return: `42`; stdout: `""`.
- [Bounded retry](../examples/patterns/retry.atto) — Retry a failed operation with a fixed attempt budget; no timing or network claim. Intended return: `42`; stdout: `""`.
- [Circuit breaker](../examples/patterns/circuit-breaker.atto) — Stop calling an operation once a bounded failure threshold opens the circuit. Intended return: `42`; stdout: `""`.

## Qualification

Run `npm --prefix play test` and real Chromium E2E (`npm --prefix play run test:e2e`). Record exact source and compiler digests, guest return/stdout, negative tests, and independent backend evidence before any promotion. Keep these teaching examples out of the executable showcase and autorun allowlist. Deployment requires the repository's reviewed Pages release process.

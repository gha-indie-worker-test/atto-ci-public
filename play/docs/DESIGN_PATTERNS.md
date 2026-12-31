# Design patterns in the AttoLang playground

68 independent teaching programs, organized by paradigm, including all 23 GoF patterns. Use the **Design patterns** groups in the /play/ program picker. Select a program, read its intent, then compile or execute it manually with the pinned browser compiler.

**Unverified** means no blanket browser or cross-backend qualification is claimed. The intended return/stdout are learning oracles, not execution receipts. The canonical [pattern catalog](../pattern-catalog.json) records the expected results, pinned compiler baseline and exact native/backend candidate source blobs. Its tests probe every source and require previously executed guests to keep executing; structured rejections remain NOT_QUALIFIED. Successful Node guests do not alone qualify programs for the executable showcase. AOP examples use explicit wrappers and composition, not native aspect weaving. Architecture and concurrency examples are bounded teaching models, not production infrastructure.

Each example has a second input. Run the original, change the indicated expression in the code and run it again. For example, the abstract factory switches from touch controls to compact controls. The same two rows need 112 pixels in one family and 64 in the other. The tests execute both variants as a file and as a project and compare the return value and printed output.

The singleton example scopes one instance to the program entry point. The higher-order example passes an object with a call method. The partial application example captures a rate in a local lambda. These are bounded examples of sharing, callback dispatch and argument binding.

All 68 patterns run with the pinned browser compiler. Select one manually and choose Execute. Some examples use concrete receiver types where the compiler rejects interface-typed arguments. These calls use static dispatch.

## OOP — creational

- [Singleton](../examples/patterns/singleton.atto) — Share one configuration across two clients in main. The scope controls the lifetime, with no global uniqueness guarantee. Intended return: `12`; stdout: `""`.
- [Factory Method](../examples/patterns/factory-method.atto) — Create a shipping label with a service-specific transit time. Intended return: `9`; stdout: `""`.
- [Abstract Factory](../examples/patterns/abstract-factory.atto) — Compare compact and touch layouts built from matched toolbar and row heights. Intended return: `112`; stdout: `""`.
- [Builder](../examples/patterns/builder.atto) — Configure a panel in stages and validate its dimensions before calculating area. Intended return: `56`; stdout: `""`.
- [Prototype](../examples/patterns/prototype.atto) — Clone a print preset and increase its copy count without changing the original. Intended return: `6`; stdout: `""`.

## OOP — structural

- [Adapter](../examples/patterns/adapter.atto) — Convert a legacy meter reading in tenths of a degree into whole degrees, rounding positive values. Intended return: `24`; stdout: `""`.
- [Bridge](../examples/patterns/bridge.atto) — Separate a framed line of text from the device that measures it. Intended return: `36`; stdout: `""`.
- [Composite](../examples/patterns/composite.atto) — Count the pages in a folder by summing two documents. Intended return: `17`; stdout: `""`.
- [Decorator](../examples/patterns/decorator.atto) — Add a gift wrap fee while preserving the price contract of a book. Intended return: `1550`; stdout: `""`.
- [Facade](../examples/patterns/facade.atto) — Quote a basket in cents with free delivery at the spending threshold. Intended return: `2700`; stdout: `""`.
- [Flyweight](../examples/patterns/flyweight.atto) — Measure two lines with the same fixed-width glyph metrics. Intended return: `168`; stdout: `""`.
- [Proxy](../examples/patterns/proxy.atto) — Check access before reading a document size. A denied request never reaches storage. Intended return: `512`; stdout: `""`.

## OOP — behavioral

- [Chain of Responsibility](../examples/patterns/chain-of-responsibility.atto) — Route refunds through a cashier and then a manager. Larger claims need manual review. Intended return: `2`; stdout: `""`.
- [Command](../examples/patterns/command.atto) — Apply an inventory adjustment and verify that undo restores the starting stock. Intended return: `42`; stdout: `""`.
- [Interpreter](../examples/patterns/interpreter.atto) — Evaluate a small arithmetic expression encoded as nested opcode calls. Intended return: `30`; stdout: `""`.
- [Iterator](../examples/patterns/iterator.atto) — Find the first sensor reading above a threshold without inspecting later samples. Intended return: `26`; stdout: `""`.
- [Mediator](../examples/patterns/mediator.atto) — Route a doorbell to the lobby during the day and to security at night. Intended return: `307`; stdout: `""`.
- [Memento](../examples/patterns/memento.atto) — Restore a saved editor zoom after previewing a different magnification. Intended return: `125`; stdout: `""`.
- [Observer](../examples/patterns/observer.atto) — Publish a temperature to a display and an alarm. The publisher negates the reading when the alarm fires. Intended return: `-35`; stdout: `""`.
- [State](../examples/patterns/state.atto) — Move an order from pending to paid to shipped. Shipping before payment fails. Intended return: `2`; stdout: `""`.
- [Strategy](../examples/patterns/strategy.atto) — Choose between a percentage discount and a fixed voucher for the same basket. Intended return: `900`; stdout: `""`.
- [Template Method](../examples/patterns/template-method.atto) — Add packing time after a service supplies its delivery estimate. Intended return: `5`; stdout: `""`.
- [Visitor](../examples/patterns/visitor.atto) — Calculate the area of a square by sending its side length to an external operation. Intended return: `81`; stdout: `""`.
- [Command — concrete receiver](../examples/patterns/command-interface.atto) — Post a deposit through a command and verify that reversing it restores the opening balance. Intended return: `54`; stdout: `""`.
- [Observer — per-call subscribers](../examples/patterns/observer-subject.atto) — Notify two donation funds and total their matching contributions. One fund matches twice the gift. Intended return: `45`; stdout: `""`.
- [Visitor — multiple element types](../examples/patterns/visitor-multi-element.atto) — Score a numeric response and a completion flag with separate visitor methods. Intended return: `32`; stdout: `""`.

## Functional programming

- [Function composition](../examples/patterns/function-composition.atto) — Convert a temperature to Fahrenheit before subtracting the freezing point. Intended return: `45`; stdout: `""`.
- [Higher-order function](../examples/patterns/higher-order-function.atto) — Pass a configured time adjustment to a scheduler that applies it twice. This models a callback with a concrete object. Intended return: `50`; stdout: `""`.
- [Closure](../examples/patterns/closure.atto) — Charge the original postage rate even after entering a scope with a different local rate. Intended return: `24`; stdout: `""`.
- [Currying / partial application](../examples/patterns/currying.atto) — Partially apply an hourly rate to price two shifts. The closure remains local. Intended return: `144`; stdout: `""`.
- [Functor (Option map)](../examples/patterns/functor.atto) — Convert an optional number of minutes to seconds while preserving a missing measurement. Intended return: `180`; stdout: `""`.
- [Applicative (Option lift2)](../examples/patterns/applicative.atto) — Compute an area only when both independent side measurements are available. Intended return: `63`; stdout: `""`.
- [Monad (Option bind)](../examples/patterns/monad.atto) — Check a positive balance and then check that it stays positive after a withdrawal. Intended return: `15`; stdout: `""`.
- [Lens](../examples/patterns/lens.atto) — Replace one coordinate and verify the untouched coordinate and original point. Intended return: `6`; stdout: `""`.
- [Continuation / CPS](../examples/patterns/continuation.atto) — Price two tickets, then pass the subtotal to a completion object that adds a booking fee. Intended return: `37`; stdout: `""`.
- [Fold](../examples/patterns/fold.atto) — Count seats in a triangular theater with one more seat per successive row. Intended return: `21`; stdout: `""`.
- [Unfold](../examples/patterns/unfold.atto) — Find the first departure after minute 30 from a schedule seeded with a start time. Intended return: `40`; stdout: `""`.
- [Memoization](../examples/patterns/memoization.atto) — Reuse a saved triangular number and compute a second key on a miss. Intended return: `31`; stdout: `""`.

## Data-oriented programming

- [Separate code from data](../examples/patterns/separate-code-data.atto) — Price a shipment by passing a line item to a separate calculation. Intended return: `48`; stdout: `""`.
- [Immutable data + pure transformations](../examples/patterns/immutable-transform.atto) — Build a new counter after adding a pair of tickets and verify the old count. Intended return: `14`; stdout: `""`.
- [Schema as data / data contracts](../examples/patterns/schema-as-data.atto) — Validate a brightness setting against a range passed as data. Zero signals rejection. Intended return: `75`; stdout: `""`.
- [Array of structs (AoS)](../examples/patterns/array-of-structs.atto) — Move the first particle along x and read its updated coordinate through a column view. Intended return: `15`; stdout: `""`.
- [Struct of arrays (SoA)](../examples/patterns/struct-of-arrays.atto) — Apply a velocity correction to the second particle and inspect the velocity column. Intended return: `7`; stdout: `""`.
- [Array of structures of arrays (AoSoA)](../examples/patterns/array-of-struct-of-arrays.atto) — Read the first particle in the partially filled second block. Intended return: `28`; stdout: `""`.
- [Entity component system (ECS)](../examples/patterns/entity-component-system.atto) — Advance two positions with matching velocity components and sum the new positions. Intended return: `54`; stdout: `""`.
- [Data transformation pipeline](../examples/patterns/data-pipeline.atto) — Discard negative readings, double the valid samples and sum the calibrated signal. Intended return: `36`; stdout: `""`.

## Aspect-oriented programming

- [Spectator](../examples/patterns/spectator.atto) — Observe a withdrawal without modifying its result. The trace reports a low balance. Intended return: `65`; stdout: `"low balance\n"`.
- [Regulator](../examples/patterns/regulator.atto) — Limit the number of seats that can be booked before calculating a fare. Intended return: `75`; stdout: `""`.
- [Patch](../examples/patterns/patch.atto) — Correct a legacy billing function that rounds partial hours down. Intended return: `3`; stdout: `""`.
- [Extension](../examples/patterns/extension.atto) — Add a weekend premium to a base hourly wage without changing payroll calculation. Intended return: `120`; stdout: `""`.
- [Heterarchical design](../examples/patterns/heterarchical-design.atto) — Compare the same two pricing rules in opposite orders. Each rule is independent of the other. Intended return: `88`; stdout: `""`.
- [Logging aspect](../examples/patterns/logging-aspect.atto) — Log the start and end of a parcel weighing operation while preserving its result. Intended return: `3000`; stdout: `"begin\nend\n"`.
- [Transaction aspect](../examples/patterns/transaction-aspect.atto) — Roll back a proposed debit if it would overdraw a wallet. This is a local transaction model. Intended return: `55`; stdout: `""`.
- [Authorization aspect](../examples/patterns/authorization-aspect.atto) — Require the export permission before pricing an export by its page count. Intended return: `24`; stdout: `""`.
- [Caching aspect](../examples/patterns/caching-aspect.atto) — Serve a saved quote for one route and fetch a fresh price for another. Only misses print a trace. Intended return: `95`; stdout: `"fetch\n"`.

## Architecture and domain patterns

- [Repository](../examples/patterns/repository.atto) — Look up inventory by product ID and distinguish an empty bin from a missing product. Intended return: `17`; stdout: `""`.
- [Unit of Work](../examples/patterns/unit-of-work.atto) — Stage two inventory reservations and apply both only if stock covers the whole request. Intended return: `7`; stdout: `""`.
- [CQRS](../examples/patterns/cqrs.atto) — Reserve seats through a command and query the updated occupancy percentage. Intended return: `65`; stdout: `""`.
- [Event Sourcing](../examples/patterns/event-sourcing.atto) — Replay deposits and withdrawals, then compare full replay with resuming from a checkpoint. Intended return: `65`; stdout: `""`.
- [Saga / Process Manager](../examples/patterns/saga.atto) — Reserve ten credits and restore them if shipment fails. Intended return: `90`; stdout: `""`.
- [Dependency injection](../examples/patterns/dependency-injection.atto) — Calculate time left before a deadline using a clock supplied by the caller. Intended return: `15`; stdout: `""`.
- [Ports and adapters](../examples/patterns/ports-adapters.atto) — Convert a stored case count into units, then apply the domain reorder rule. Intended return: `12`; stdout: `""`.

## Concurrency and messaging models

- [Publish / subscribe](../examples/patterns/publish-subscribe.atto) — Route a stock update to two subscribers and ignore unrelated topics. This model dispatches synchronously. Intended return: `13`; stdout: `""`.
- [Producer / consumer](../examples/patterns/producer-consumer.atto) — Model a one-slot queue that rejects a second offer before the consumer processes the first item. Intended return: `14`; stdout: `""`.
- [Supervision / restart policy](../examples/patterns/supervision.atto) — Model a restart budget for a worker that fails twice. Return the surviving generation or report exhaustion. Intended return: `3`; stdout: `""`.
- [Backpressure](../examples/patterns/backpressure.atto) — Pause a producer at the high watermark and only resume it at the low watermark. Intended return: `1`; stdout: `""`.
- [Bounded retry](../examples/patterns/retry.atto) — Calculate total scheduled delay before the third attempt succeeds. No timer runs in this model. Intended return: `30`; stdout: `""`.
- [Circuit breaker](../examples/patterns/circuit-breaker.atto) — Open after three failures, reject early requests and probe after cooldown. Return the new failure count. Intended return: `0`; stdout: `""`.

## Qualification

Run `npm --prefix play test` and real Chromium E2E (`npm --prefix play run test:e2e`). Record exact source and compiler digests, guest return/stdout, negative tests, and independent backend evidence before any promotion. Keep these teaching examples out of the executable showcase and autorun allowlist. Deployment requires the repository's reviewed Pages release process.

## Result payloads in the two compiler versions

The [runnable guard](../examples/preview/result-guard-guest.atto) follows the published compiler and the [conformance fixture](https://github.com/atto-lang/atto-platform-conformance/blob/e7e54c22e4e5a7bf34206443f20f1619b47a085d/fixtures/adt-guard-v1/pass/adt-result-err-guard.atto). It uses `on Err(message)` to introduce a name.

The [explicit capture preview](../examples/preview/result-explicit-capture.atto) uses the [proposed explicit binding grammar](https://github.com/atto-lang/atto-spec/pull/767). Use `on Err.(-> message)` to introduce a name and `on Ok.(-> n)` to bind the success value. A bare identifier inside the dotted form compares with an existing value in that proposal. Construct values with `Err("bad")` or `Ok(17)`.

Run `node --test tests/browser-labs.test.mjs` from the play directory. Set `ATTO_EXPLICIT_CAPTURE_WASM` to a candidate compiler supporting explicit bindings to exercise all three match paths in file and project mode. Set `ATTO_LAB_ATTOC` to the native compiler built at the published receipt's source commit to compare guest bytes for every lab and pattern, including each suggested edit.

The eight additional labs reference their source fixtures in comments. They were checked against [atto-spec](https://github.com/atto-lang/atto-spec/tree/6c0d0d0c635c2bd10efd3206b806289c95d13928) and [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance/tree/e7e54c22e4e5a7bf34206443f20f1619b47a085d). Each demonstrates the bounded syntax available to the published compiler.

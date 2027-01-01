# Design patterns in the AttoLang playground

68 independent teaching programs, organized by paradigm, including all 23 GoF patterns. Use the **Design patterns** groups in the /play/ program picker. Select a program, read its intent, then compile or execute it manually with the pinned browser compiler.

**Unverified** means no blanket browser or cross-backend qualification is claimed. The intended return/stdout are learning oracles, not execution receipts. The canonical [pattern catalog](../pattern-catalog.json) records the expected results, pinned compiler baseline and exact native/backend candidate source blobs. Its tests probe every source and require previously executed guests to keep executing; structured rejections remain NOT_QUALIFIED. Successful Node guests do not alone qualify programs for the executable showcase. AOP examples use explicit wrappers and composition, not native aspect weaving. Architecture and concurrency examples are bounded teaching models, not production infrastructure.

Each example has a second input. Run the original, change the indicated expression in the code and run it again. For example, the abstract factory switches from touch controls to compact controls. The same two rows need 112 pixels in one family and 64 in the other. The tests execute both variants as a file and as a project and compare the return value and printed output.

The singleton example scopes one instance to the program entry point. The higher-order example passes an object with a call method. The partial application example captures a rate in a local lambda. These are bounded examples of sharing, callback dispatch and argument binding.

All 68 patterns run with the pinned browser compiler. Select one manually and choose Execute. Some examples use concrete receiver types where the compiler rejects interface-typed arguments. These calls use static dispatch.

## OOP — creational

- [Singleton](../examples/patterns/singleton.atto) — Read the settings once and let every part of the program share them. The file is opened a single time. Intended return: `14`; stdout: `"reading the settings file\nsearch may try 3 times\ncheckout may try 3 times\nimage upload may try 3 times\nnightly backup may try 5 times\n"`.
- [Factory Method](../examples/patterns/factory-method.atto) — Ship parcels through depots that each make their own kind of label. The shipping steps stay the same. Intended return: `21`; stdout: `"passport by air, arrives on day 3\nmedicine by air, arrives on day 5\npiano by sea, arrives on day 13\n"`.
- [Abstract Factory](../examples/patterns/abstract-factory.atto) — Build a list screen from a matched family of parts. A touch toolbar never ends up above compact rows. Intended return: `9`; stdout: `"compact rows: 6, unused pixels: 16\ntouch rows: 3, unused pixels: 12\n"`.
- [Builder](../examples/patterns/builder.atto) — Assemble an HTTP request in readable steps. Sending rejects a request with no path or a GET with a body. Intended return: `2`; stdout: `"GET /orders []\nerror: GET cannot carry a body\nPOST /orders [tea]\nerror: no path\n"`.
- [Prototype](../examples/patterns/prototype.atto) — Prepare two print jobs by copying a configured template instead of filling in every setting again. Intended return: `62`; stdout: `"handout: copies 10, margin 15, grey\nflyer: copies 50, margin 15, colour\ntemplate: copies 2, margin 15, grey\n"`.

## OOP — structural

- [Adapter](../examples/patterns/adapter.atto) — Let a checkout that counts in cents use an old card terminal that wants dollars and cents and answers in codes. Intended return: `4599`; stdout: `"  terminal got 45 dollars, cents 99\npaid\n  terminal got 250 dollars, cents 0\nover the limit\n  terminal got 0 dollars, cents 0\nnothing to pay\n"`.
- [Bridge](../examples/patterns/bridge.atto) — Combine two kinds of message with two ways to send them. Four combinations need no extra classes. Intended return: `7`; stdout: `"email: remember to water the plants\nsms: ALARM water on the floor\n"`.
- [Composite](../examples/patterns/composite.atto) — Print a folder tree with sizes. A folder answers the same question as a file by asking everything inside it. Intended return: `49`; stdout: `"home/\n  letter.txt\n  photos/\n    beach.png\n    garden.png\n    total 45\n  total 49\n"`.
- [Decorator](../examples/patterns/decorator.atto) — Stack price rules around an order. Each layer returns another order, so the next layer cannot tell the difference. Intended return: `3050`; stdout: `"capped(wrapped(book)) costs 1500\nwrapped(capped(book)) costs 1550\n"`.
- [Facade](../examples/patterns/facade.atto) — Place an order through one method that checks stock, prices the goods and picks a shipping rate. Intended return: `6300`; stdout: `"lamp: goods 4800, shipping 0\ncable: goods 1200, shipping 300\nsofa: not enough stock\n"`.
- [Flyweight](../examples/patterns/flyweight.atto) — Lay out a word from shared glyphs. Repeated letters reuse one glyph and only their position changes. Intended return: `35`; stdout: `"B at 0\nA at 9\nN at 17\nA at 27\nnext letter at 35\n"`.
- [Proxy](../examples/patterns/proxy.atto) — Put access checks in front of a document store. Denied requests are logged and never reach the store. Intended return: `2`; stdout: `"granted: handbook\n  store reads handbook\ndenied: roadmap\ngranted: roadmap\n  store reads roadmap\ndenied: salaries\n"`.

## OOP — behavioral

- [Chain of Responsibility](../examples/patterns/chain-of-responsibility.atto) — Pass refund claims along a cashier, a manager and a director. Each approves within a limit or forwards the claim. Intended return: `1250`; stdout: `"cashier approves\n50\ncashier forwards\nmanager approves\n300\ncashier forwards\nmanager forwards\ndirector approves\n900\nrejected: not a refund\n"`.
- [Command](../examples/patterns/command.atto) — Run three account commands and undo them in reverse order. A refused withdrawal is never undone. Intended return: `100`; stdout: `"balance 150\nrefused, still 150\nbalance 120\nundo to 150\nundo to 100\n"`.
- [Interpreter](../examples/patterns/interpreter.atto) — Walk the syntax tree of a pricing formula. One pass prints it and another evaluates it. Intended return: `25`; stdout: `"(((price * quantity) + shipping) / people)\n25\nerror: nobody to split the bill\n"`.
- [Iterator](../examples/patterns/iterator.atto) — Read orders from a paged source as one sequence. A total reads every page, and a search stops at the first match. Intended return: `120`; stdout: `"total\nfetch page 1\nfetch page 2\nfetch page 3\nsearch\nfetch page 1\nfetch page 2\n"`.
- [Mediator](../examples/patterns/mediator.atto) — Let a control tower decide which plane lands next. Planes talk to the tower and never to each other. Intended return: `7`; stdout: `"shuttle 4 lands at minute 10 after waiting 0\ncargo 9 lands at minute 15 after waiting 3\nmail 2 lands at minute 20 after waiting 4\nshuttle 7 lands at minute 40 after waiting 0\nminutes spent waiting: 7\n"`.
- [Memento](../examples/patterns/memento.atto) — Save a drawing before a risky edit and restore it when the result is invalid. A valid edit is kept. Intended return: `60`; stdout: `"widen: kept\nflip: invalid, restored\n60\n"`.
- [Observer](../examples/patterns/observer.atto) — Publish cold-room temperatures to a display and an alarm. The alarm reacts only when a reading crosses its limit. Intended return: `2`; stdout: `"display 9\nalarm: too warm\ndisplay 11\ndisplay 6\nalarm: recovered\ndisplay 10\nalarm: too warm\n"`.
- [State](../examples/patterns/state.atto) — Run an order through payment, shipping and cancellation. Illegal moves are refused and leave it unchanged. Intended return: `3`; stdout: `"pending + ship: refused\npending + pay -> paid\npaid + ship -> shipped\nshipped + cancel: refused\n"`.
- [Strategy](../examples/patterns/strategy.atto) — Price each basket with two discount rules and charge the cheaper one. A voucher below its minimum spend changes nothing. Intended return: `3400`; stdout: `"percentage wins\n900\nvoucher wins\n2500\n"`.
- [Template Method](../examples/patterns/template-method.atto) — Print one stock report as plain text and as a Markdown table. The base class owns the order of the steps. Intended return: `2`; stdout: `"STOCK REPORT\ntea: sold out\ncoffee: in stock\nsugar: sold out\n| Item | Status |\n| tea | sold out |\n| coffee | in stock |\n| sugar | sold out |\n"`.
- [Visitor](../examples/patterns/visitor.atto) — Run two separate reports over the same basket. The basket items know nothing about prices or parcels. Intended return: `1790`; stdout: `"price in cents: 1790\nweight in grams: 2510\n"`.
- [Command — concrete receiver](../examples/patterns/command-interface.atto) — Post deposits as objects that can run and undo themselves, then take the last one back. Intended return: `54`; stdout: `"open: 42\npost: 54\npost: 554\nundo: 54\n"`.
- [Observer — per-call subscribers](../examples/patterns/observer-subject.atto) — Tell price watchers about each new price. Every watcher decides alone whether to buy. Intended return: `3`; stdout: `"price is now 52\nprice is now 38\n  Ana buys\nprice is now 24\n  Ana buys\n  Ben buys\n"`.
- [Visitor — multiple element types](../examples/patterns/visitor-multi-element.atto) — Mark a quiz with three kinds of question. Each question sends itself to the method that can mark it. Intended return: `6`; stdout: `"choice: right\nestimate: close enough\nessay: long enough\nchoice: wrong\n"`.

## Functional programming

- [Function composition](../examples/patterns/function-composition.atto) — Build a ticket price from two small steps and show that their order changes the result. Intended return: `35`; stdout: `"one voucher: 35\nvoucher each: 30\n"`.
- [Higher-order function](../examples/patterns/higher-order-function.atto) — Give a retry loop the action to repeat and the number of attempts it may use. Intended return: `3`; stdout: `"attempt 1: busy\nattempt 2: busy\nattempt 3: done\n"`.
- [Closure](../examples/patterns/closure.atto) — Build a shipping price from a rate per kilogram and a fee, then price three parcels. A later rate change does not affect it. Intended return: `210`; stdout: `"rate inside the block 50\n34\n70\n106\n"`.
- [Currying / partial application](../examples/patterns/currying.atto) — Fix the hourly rate once, then price each shift by its hours alone. Intended return: `234`; stdout: `"Monday 54\nFriday 72\nSaturday 108\n"`.
- [Functor (Option map)](../examples/patterns/functor.atto) — Convert sensor readings from minutes to seconds. A sensor that sent nothing stays missing. Intended return: `480`; stdout: `"door: 300 s\nwindow: no reading\nhall: 180 s\n"`.
- [Applicative (Option lift2)](../examples/patterns/applicative.atto) — Work out floor areas from two measurements. One missing side means there is no area. Intended return: `83`; stdout: `"kitchen: 63\nbedroom: measure again\nstudy: 20\n"`.
- [Monad (Option bind)](../examples/patterns/monad.atto) — Look up a customer, their account and its credit limit. The first missing link ends the chain. Intended return: `500`; stdout: `"no credit\naccount 71\ncredit approved\n"`.
- [Lens](../examples/patterns/lens.atto) — Move a window by reading and replacing one field while the rest of the window stays as it was. Intended return: `45`; stdout: `"before: x 20, size 640 by 480\nafter: x 45, size 640 by 480\n"`.
- [Continuation / CPS](../examples/patterns/continuation.atto) — Check a ticket order step by step. Each step is told what to do next instead of returning. Intended return: `37`; stdout: `"1. check the order: ok\n2. price the tickets: 34\n3. add the booking fee: 37\n1. check the order: nothing to buy\n"`.
- [Fold](../examples/patterns/fold.atto) — Reduce one list of expenses in two ways. One fold finds the total and the other finds the largest item. Intended return: `101`; stdout: `"largest 45\ntotal 101\n"`.
- [Unfold](../examples/patterns/unfold.atto) — Grow a loan repayment plan from a starting balance. Each step prints a payment and produces the next balance. Intended return: `5`; stdout: `"refused: the debt would never shrink\npay 300, left 800\npay 300, left 580\npay 300, left 338\npay 300, left 71\npay 78, left 0\n"`.
- [Memoization](../examples/patterns/memoization.atto) — Count the routes through a street grid. Remembering the previous row replaces thousands of repeated calls with a few additions. Intended return: `126`; stdout: `"calls without memory 251\nadditions with memory 20\n"`.

## Data-oriented programming

- [Separate code from data](../examples/patterns/separate-code-data.atto) — Keep order lines as plain records and put pricing and packing in separate functions. Intended return: `78`; stdout: `"mugs boxes 2\nbowls boxes 1\nmugs cost 48\nbowls cost 30\n"`.
- [Immutable data + pure transformations](../examples/patterns/immutable-transform.atto) — Record a match as a series of new scores and keep every earlier one. Intended return: `21`; stdout: `"kick-off 0-0\nfirst goal 1-0\nsecond goal 1-1\nfull time 2-1\n"`.
- [Schema as data / data contracts](../examples/patterns/schema-as-data.atto) — Check form fields against rules stored as records. One validator handles every field and names the broken rule. Intended return: `2`; stdout: `"age: too large\nage: ok\nseats: too small\nseats: ok\n"`.
- [Array of structs (AoS)](../examples/patterns/array-of-structs.atto) — Move balls through a corridor and bounce them off both walls. Each step reads and writes every field of one ball. Intended return: `5`; stdout: `"ball 0 at 14, bounces 1\nball 1 at 7, bounces 2\nball 2 at 9, bounces 2\n"`.
- [Struct of arrays (SoA)](../examples/patterns/struct-of-arrays.atto) — Find what a warehouse must reorder and what it costs. Each pass reads only the columns it needs. Intended return: `245`; stdout: `"units in stock 115\nreorder 18 of 102\nreorder 25 of 104\nreorder 4 of 105\ncost 245\n"`.
- [Array of structures of arrays (AoSoA)](../examples/patterns/array-of-struct-of-arrays.atto) — Mix two audio tracks in blocks of four samples. The last block is only half full. Intended return: `96`; stdout: `"block of 4 sums to 50\nblock of 2 sums to 46\narray index outside logical length\n"`.
- [Entity component system (ECS)](../examples/patterns/entity-component-system.atto) — Move three game entities and remove the one that leaves the field. A wall has a position but no speed. Intended return: `2`; stdout: `"0 at 11\n1 at 24 removed\n2 at 9\n"`.
- [Data transformation pipeline](../examples/patterns/data-pipeline.atto) — Clean raw sensor readings, convert them to Celsius and average them. Faulty readings are dropped and counted. Intended return: `20`; stdout: `"15\n20\ndropped\n25\ndropped\n"`.

## Aspect-oriented programming

- [Spectator](../examples/patterns/spectator.atto) — Watch withdrawals from an account and warn about low balances without changing any result. Intended return: `15`; stdout: `"balance 100 -> 65\nbalance 65 -> 15\n  warning: low balance\n"`.
- [Regulator](../examples/patterns/regulator.atto) — Limit how many seats one booking may take before the fare is worked out. Intended return: `175`; stdout: `"Ada asks for 3: fare 75\nKim asks for 4: fare 100\nLee asks for 9: refused, 1 to 4 seats only\nSam asks for 0: refused, 1 to 4 seats only\n"`.
- [Patch](../examples/patterns/patch.atto) — Fix a shipping rule that charges for orders of exactly 50 without touching the old function. Intended return: `12`; stdout: `"order 49: was 6, now 6\norder 50: was 6, now 0\norder 51: was 0, now 0\n"`.
- [Extension](../examples/patterns/extension.atto) — Add weekend and night premiums to a payroll rule without editing the rule itself. Intended return: `330`; stdout: `"weekday: 160\nweekend night: 280\nshort night: 50\n"`.
- [Heterarchical design](../examples/patterns/heterarchical-design.atto) — Let two rules lead in turn. Safety leads when a road is icy, and speed leads when it is dry. Intended return: `150`; stdout: `"highway, dry: 90\nbridge, icy: 60\n"`.
- [Logging aspect](../examples/patterns/logging-aspect.atto) — Record the start, end and result of parcel operations without adding log lines to them. Intended return: `3012`; stdout: `"begin weigh 3\nend weigh 3000\nbegin stack 3\nend stack 12\n"`.
- [Transaction aspect](../examples/patterns/transaction-aspect.atto) — Move money between two accounts so that either both balances change or neither does. Intended return: `55`; stdout: `"transfer 25: committed\ntransfer 900: rolled back\nsavings 55, current 35\n"`.
- [Authorization aspect](../examples/patterns/authorization-aspect.atto) — Check a caller's rights before each report action, in one place instead of in every action. Intended return: `24`; stdout: `"delete: refused\nexport: allowed\n"`.
- [Caching aspect](../examples/patterns/caching-aspect.atto) — Look up shipping quotes through a one-entry cache and count the slow lookups it could not avoid. Intended return: `2`; stdout: `"  slow lookup for zone 4\nzone 4 costs 40\nzone 4 costs 40\n  slow lookup for zone 9\nzone 9 costs 90\n"`.

## Architecture and domain patterns

- [Repository](../examples/patterns/repository.atto) — Look up products by number and count the ones that need restocking. An empty shelf and an unknown product are different answers. Intended return: `2`; stdout: `"101: enough\n102: restock\n103: restock\n104: unknown product\n"`.
- [Unit of Work](../examples/patterns/unit-of-work.atto) — Reserve every line of an order or none of them. One line without enough stock rolls back the whole order. Intended return: `12`; stdout: `"order from stock 20\n  committed\norder from stock 12\n  line 2 fails: rolled back\n"`.
- [CQRS](../examples/patterns/cqrs.atto) — Book seats through commands that can be refused, and read occupancy through queries that change nothing. Intended return: `90`; stdout: `"booking accepted\nseats available\nbooking refused\nbooking accepted\nalmost full\n"`.
- [Event Sourcing](../examples/patterns/event-sourcing.atto) — Rebuild an account balance from its event log. Resuming from a snapshot must give the same answer as a full replay. Intended return: `85`; stdout: `"after two events 70\nresumed 85\nfull replay 85\n"`.
- [Saga / Process Manager](../examples/patterns/saga.atto) — Book a flight, a hotel and a car as one trip. When a step fails, cancel the finished steps in reverse order. Intended return: `3`; stdout: `"flight: booked\nhotel: booked\ncar: sold out\nhotel: cancelled\nflight: cancelled\nflight: booked\nhotel: booked\ncar: booked\ntrip confirmed\n"`.
- [Dependency injection](../examples/patterns/dependency-injection.atto) — Hand a shop its clock, so opening hours can be checked at any time of day without waiting. Intended return: `2`; stdout: `"hour 8: opens later\nhour 9: open\nhour 12: open\nhour 18: closed for today\n"`.
- [Ports and adapters](../examples/patterns/ports-adapters.atto) — Apply one reorder rule to stock from two systems. One counts full crates, the other counts broken items too. Intended return: `13`; stdout: `"tea: 24 in stock, order 6\nmugs: 23 in stock, order 7\n"`.

## Concurrency and messaging models

- [Publish / subscribe](../examples/patterns/publish-subscribe.atto) — Route shop messages by topic to billing, a warehouse and an audit log. A message without a subscriber is reported. Intended return: `5`; stdout: `"ordered\n  to billing\n  to warehouse\n  to audit\nviewed\n  no subscriber\nrefunded\n  to billing\n  to audit\n"`.
- [Producer / consumer](../examples/patterns/producer-consumer.atto) — Run a producer and a slower consumer over a queue with room for three items. The producer waits whenever the queue is full. Intended return: `3`; stdout: `"tick 6: producer waits\ntick 8: producer waits\ntick 10: producer waits\n"`.
- [Supervision / restart policy](../examples/patterns/supervision.atto) — Restart a crashed worker, but give up when it crashes three times within ten seconds. Isolated crashes are tolerated. Intended return: `31`; stdout: `"crash at 5: restarted\ncrash at 14: restarted\ncrash at 25: restarted\ncrash at 28: restarted\ncrash at 31: giving up\n"`.
- [Backpressure](../examples/patterns/backpressure.atto) — Pause a fast producer when its queue fills and resume it once the consumer has caught up. Without the pause the queue would keep growing. Intended return: `8`; stdout: `"pause at tick 6\nresume at tick 8\npause at tick 12\n"`.
- [Bounded retry](../examples/patterns/retry.atto) — Retry a busy server with doubling delays up to a limit. An invalid request fails at once because waiting cannot fix it. Intended return: `70`; stdout: `"invalid request, no retry\nbusy, wait 10\nbusy, wait 20\nbusy, wait 40\naccepted\n"`.
- [Circuit breaker](../examples/patterns/circuit-breaker.atto) — Stop calling a failing service after three errors in a row. Probe it once after a pause and close again when it recovers. Intended return: `7`; stdout: `"0 ok\n1 error\n2 error\n3 error\n4 open: rejected\n5 error\n6 open: rejected\n7 ok\n8 ok\n"`.

## Qualification

Run `npm --prefix play test` and real Chromium E2E (`npm --prefix play run test:e2e`). Record exact source and compiler digests, guest return/stdout, negative tests, and independent backend evidence before any promotion. Keep these teaching examples out of the executable showcase and autorun allowlist. Deployment requires the repository's reviewed Pages release process.

## Result payloads in the two compiler versions

The [runnable guard](../examples/preview/result-guard-guest.atto) follows the published compiler and the [conformance fixture](https://github.com/atto-lang/atto-platform-conformance/blob/e7e54c22e4e5a7bf34206443f20f1619b47a085d/fixtures/adt-guard-v1/pass/adt-result-err-guard.atto). It uses `on Err(message)` to introduce a name.

The [explicit capture preview](../examples/preview/result-explicit-capture.atto) uses the [proposed explicit binding grammar](https://github.com/atto-lang/atto-spec/pull/767). Use `on Err.(-> message)` to introduce a name and `on Ok.(-> n)` to bind the success value. A bare identifier inside the dotted form compares with an existing value in that proposal. Construct values with `Err("bad")` or `Ok(17)`.

Run `node --test tests/browser-labs.test.mjs` from the play directory. Set `ATTO_EXPLICIT_CAPTURE_WASM` to a candidate compiler supporting explicit bindings to exercise all three match paths in file and project mode. Set `ATTO_LAB_ATTOC` to the native compiler built at the published receipt's source commit to compare guest bytes for every lab and pattern, including each suggested edit.

The eight additional labs reference their source fixtures in comments. They were checked against [atto-spec](https://github.com/atto-lang/atto-spec/tree/6c0d0d0c635c2bd10efd3206b806289c95d13928) and [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance/tree/e7e54c22e4e5a7bf34206443f20f1619b47a085d). Each demonstrates the bounded syntax available to the published compiler.

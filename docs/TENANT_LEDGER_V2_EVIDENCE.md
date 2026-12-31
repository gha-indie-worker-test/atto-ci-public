# Tenant ledger v2: reference evidence and runtime obligations

This extends the existing tenant admission and hosted permission contracts; it does not replace them or certify any isolation profile.

## Executed local reference

Node 22.16.0: 13/13 tests passed. The state-space test replayed 88 distinct abstract states and 1,232 attempted transitions (308 accepted, 924 rejected) against the serialized ledger. Model limits: two tenants, two resource dimensions (CPU/memory), one live ticket per tenant, a single non-replenished CPU window. The other tests cover all seven dimensions individually and simultaneous admission. The state-space driver restricts each tenant to one live ticket; this is not a constraint imposed by the production ledger.

Local mutation controls: three temporary modifications to the reference (refund consumed CPU, ignore retirement, omit aggregate host quota) each caused the finite state test to fail. The original source was restored; these controls are test sensitivity evidence, not runtime security tests.

Invariants: host/tenant live-resource charges equal admitted minus physically retired quantities; cumulative consumed CPU remains charged for the window; rejection changes no balances; closure denies new admission; cancellation does not imply physical retirement. CPU and memory bounds are checked on every reachable modeled edge, including rejected transitions. No proof of concurrent linearizability, crash durability, real physical reclamation or arbitrary dimensions/tenant counts follows from this finite exploration.

## Backend integration checklist (NOT_EXECUTED)

| Backend | Required independent integration |
|---|---|
| LLVM | Native actor arenas and scheduler; preserve charges through native owner retirement and old/new code overlap |
| Java/Graal | Tenant-local allocation and carrier budgets; physical retirement before credit refund |
| .NET | NativeAOT runtime tenant ledger and external-owner settlement |
| Wasm | Host-owned memory, worker, mailbox and operation accounting |
| Wasmtime | Store/fuel and host resource accounting; reconcile existing fuel refinement work |
| Forge | Native runtime quotas and generation leases |
| Cranelift | OresVM admission and continuation retirement |
| Rust | Runtime-owned budget/guest integration, distinct native and Wasm receipts |
| JavaScript | Host-mediated worker/tenant accounting; no claim of hostile confinement |
| Self-hosted Atto | Compiler artifact and runtime adapter evidence |
| Realtime | Bounded fixed-capacity profile, independently measured/proved timing |
| HDL | Explicitly report unsupported hosted resources; do not report as passing |

Each supported target must run compiled guest positive and negative tests against an independent host observer. Require exact compiler/tree, guest artifact, target, toolchain, stepful execution and resource balances. Reject unsupported semantics instead of silently weakening isolation. No backend is certified by this document.

Related work: conformance #2/#107/#216/#1865; LLVM #585/#715/#716/#782; Wasmtime #1/#2/#5/#6/#7; formal-verification #21 and model-checker.rs #4 are overlap candidates, not audited proofs. Preserve their distinct physical retirement and fuel refinements.

## Native concurrent reference (local execution)

The C++17 host reference in `tests/tenant-ledger-native-v2.cpp` uses a single mutex as a linearization boundary for admission, close, commit and settlement, bounded arrays (4 tenants/64 live tickets), checked unsigned arithmetic, and nonrepeating IDs. Numeric IDs and retirement observations are trusted host inputs, not guest capabilities. Exact tested Git blob: `74b5742bba7094e09889275c69f42d2024bd2ea2`.

Local GCC 14 optimized `-Wall -Wextra -Werror`, ASan+UBSan, and TSan runs each passed: 7 resource exhaustion cases, 200 concurrent single-slot admission races, 200 commit/close races, 16,000 stress attempts across eight threads and two tenants, and fixed ticket-capacity/identity reuse checks. The optimized/sanitized runs admitted 15,191 / 11,838 / 15,825 operations respectively (contention-dependent). The 13 JavaScript reference tests were also rerun successfully.

Proof sketch: every mutation occurs while the same mutex is held; admission checks every tenant and host coordinate before charging any coordinate, using subtraction to avoid overflow. Settlement removes a live ticket once, retaining consumed CPU; close prevents new admission and retains existing charges. Thus a serialized execution preserves the vector bound by induction, assuming correct trusted retirement and actual accounting inputs. This does not establish fairness, bounded lock latency, crash persistence, exhaustive interleaving coverage, physical resource observation, sandbox guarantees, or production compiler integration. No compiler parity cells are promoted. CI contains the explicit native reference and sanitizer commands; hosted execution remains unverified.

## CPU budget windows — conservative reference refinement

A trusted scheduler may renew a due budget window with the current expected epoch. A successful transition advances the nonwrapping epoch, expires previous settled CPU consumption, and reconstructs CPU charges from every live reservation (reserved, committed or cancelling), without changing any other resource balance. Duplicate/stale/future ticks reject. A destroyed tenant's settled CPU stays charged to the host until the next window. Cross-window operations can conservatively consume capacity in both windows; no claim of precise physical CPU attribution. Host clock authorization and actual CPU enforcement remain external requirements; no guest may call this management operation.

Inductive invariant: live CPU reservations plus settled consumption never exceed the prior window ceiling; the next window's live-only charge is no larger. Recomputing tenant and host totals preserves both caps; settlement after renewal subtracts only unused reservation and retains observed consumption. The native reference serializes renewal with admission and settlement under its existing mutex. This does not prove starvation freedom, clock correctness, CPU time measurement, or crash durability.

Local Node 22.16.0: 16/16 tests passed, including original 88-state/1,232-edge model and new three-window 264-state/4,224-edge model (1,100 accepted; 3,124 rejected). Two deliberate mutations (omit host carry-forward; accept stale epoch) each failed with an assertion in the new model. Native C++17 optimized warnings-as-errors, ASan+UBSan and TSan passed including 200 additional rollover/settlement races. Exact source/test blobs: JS 983453ba3d53d7b335fd2b68538259b76e092cdd; C++ f5f57966df62fc203275f615b90039ce682bd111; window unit tests 9e87eb609b1086de951465c39c39d71614732c78; window state space 9ed9769b821eb4589e0b9dbc8cf575a8e2bb6c65.

Every backend must preserve these admission/retirement and trusted-clock properties or explicitly reject unsupported CPU windows. No compiled guest or production backend execution is established by this reference.

## Full-width CPU arithmetic: independent SMT and JVM host references

Executed Z3 4.13.3 on tests/tenant-cpu-accounting.smt2 (blob 2074852f14847b83f950847081cefe73e727e55b). Five negated arithmetic properties returned UNSAT: bounds/monotonicity, exact saturation, commutativity, associativity, strict threshold including the zero/unlimited sentinel. The truncated-millisecond comparison negative control returned SAT. The proof uses bounded mathematical integers and quotient/remainder decomposition, not compiler IR or machine-code verification. No scheduler, lock-free progress, physical timing or guest isolation proof follows.

Executed OpenJDK 21.0.12 with javac -Xlint:all -Werror on tests/TenantCpuArithmeticProbe.java (blob 83f27c05bbf4b5f33d2de3b336f03d18a320a246): 105,081 input pairs checked against BigInteger, 160,000 concurrent CAS charges including near-saturation. The reference uses unsigned long bit patterns; it must not be silently substituted for Java's current signed logical-task quota. The VM-wide adapter is still absent. LLVM #2169 is the corresponding current-main native implementation candidate. Both new files were fetched at the PR head and matched local Git blob hashes. Source-owned CI now explicitly runs these checks; no hosted execution or additional compiler parity claimed.

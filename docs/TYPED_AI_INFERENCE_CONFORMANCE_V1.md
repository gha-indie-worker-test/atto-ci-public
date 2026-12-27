# Typed AI inference conformance — draft / NOT_EXECUTED

Depends on atto-spec typed AI inference and shared library proposals. These are scenario descriptions, not executable fixtures. Use deterministic fake providers and canonical syntax only after approval.

| ID | Positive control | Negative / fault |
|---|---|---|
| AI01 | Valid record decodes | Missing required field rejected |
| AI02 | Explicit bounded repair recorded | Fabricated field rejected |
| AI03 | Valid predicate evidence | Implicit prediction-to-verified conversion rejected |
| AI04 | Complete stream commits | Partial value passed as complete rejected |
| AI05 | Bounded queue drains | Slow consumer cannot cause unbounded growth |
| AI06 | Authorized tool runs | Forged capability denied |
| AI07 | Valid typed tool arguments | Invalid arguments never execute |
| AI08 | Retry within budget | Deadline exhaustion stops retry |
| AI09 | Cancel releases resources | Late completion cannot resurrect request |
| AI10 | Replay reproduces decoded value | Replay cannot repeat committed tool effect |
| AI11 | Actor-owned result transfers legally | Borrowed actor memory cannot escape |
| AI12 | Finite AOT schema | Runtime code generation rejected in sealed profile |
| AI13 | Redacted trace | Secret interpolation/trace leak rejected |
| AI14 | Bounded parser accepts input | Deep nesting, duplicate fields and overflow rejected |
| AI15 | Explicit provider capability | Unsupported guarantee fails closed |

Run on every currently declared applicable compiler profile, in single and multi-thread modes; reconcile profile inventory with canonical matrix rather than resurrecting retired backends. Record exact source blob, compiler head/tree, toolchain, actual job steps, guest artifact, outcome and allocation/GC evidence where claimed. A host oracle is not guest execution. All scenarios and profiles remain NOT_EXECUTED. No live provider credentials needed for deterministic fixtures; statistical model quality is a separate evaluation.
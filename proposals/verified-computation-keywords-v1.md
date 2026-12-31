# Verified computation keyword proposal

Status: DRAFT / NOT_EXECUTED. Extend #1018 and #1019. All spellings proposed, not implemented. Reconcile canonical grammar and legacy proposals before adoption. Preserve full AOT, zero GC, actor isolation, stackless continuations and explicit effects.

| Keyword | Context and obligation |
|---|---|
| reference | Canonical function semantics, including effects, failures and resource transitions |
| variant | Alternative implementation with independently qualified evidence |
| equivalent | Reference binding and exact or explicitly relaxed equivalence profile |
| requires | Typed precondition; reuse existing contract syntax if present |
| ensures | Typed postcondition; reuse existing contract syntax if present |
| mesh | Typed logical device topology and membership identity |
| shard! | Explicit tensor partition with global/local shape and ownership |
| replicate! | Explicit replicated placement and consistency obligation |
| collective | Typed communication protocol, participants, epoch and sequence |
| differentiate | AOT derivative generation or explicit derivative declaration |
| forward | Primal computation in differentiation declaration |
| backward | Cotangent computation, custom derivative obligation |
| wrt | Differentiation variable binding |
| recompute | Explicit activation recomputation with effect/RNG replay contract |

All are contextual candidates; outside their grammar positions preserve ordinary identifiers. No silent fallback for unsupported syntax. Do not reserve bitwise, deterministic, CUDA, Metal or collective operation names globally.

Illustrative grammar (not canonical EBNF):
- reference fnc declaration
- variant fnc declaration equivalent reference-name
- requires expression / ensures expression in contract positions
- define mesh name as ... end; shard! expression over mesh; replicate! expression over mesh
- collective declaration
- differentiate expression wrt binding-list
- differentiate declaration containing forward and backward clauses
- recompute activation policy

Require unambiguous parsing, scope resolution, typed IR representation, effect and ownership checks, exact reference identity, proof/evidence binding and AOT lowering. Exact semantics default; bitwise profile separately declares rounding, NaN payloads, signed zero, FMA and reduction order. Partial distributed values cannot masquerade as complete values. Collective mismatch fails boundedly; cancellation retains buffers until completion fence. Backward activation lifetimes statically managed; recompute cannot replay undeclared side effects. Coordinated training checkpoints include optimizer, RNG, cursor, step and epoch.

Qualification: positive and negative grammar cases for every keyword, identifier compatibility, cross-backend compiled guest tests, stale evidence rejection, numerical oracle, collective failure and checkpoint recovery. No implementation or execution claimed.

## Preferred mesh syntax (author clarification)

```atto
define mesh training_mesh as
    rows = 8;
    cols = 8;
end

let weights = shard! tensor over training_mesh;
let bias = replicate! bias_tensor over training_mesh;
```

`shard!` and `replicate!` are intrinsic verb spellings, not bare reserved keywords. `as` and `over` are contextual clauses. The bang alone does not imply mutation or suspension. Ownership, effects and partition axis policy must be specified independently.

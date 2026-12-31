# Open Map schema v2: backend acceptance targets

Candidate contract: [atto-spec #335](https://github.com/atto-lang/atto-spec/pull/335). Historical Java #607/#776 and behavior-only spec #313 are prerequisites, not guest verification. All cases are NOT_EXECUTED; no backend support asserted. Candidate syntax must be reconciled with the final spec before converting these scenarios into executable `.atto` fixtures.

```atto
define class Person<infer T> extends Map<string, T> as
    key "foo-five": int = 5;
    key "bar-yes": bool = true;
    key ...: string;
end
```

| ID | Kind | Scenario | Oracle |
|---|---|---|---|
| MAPS01 | positive | Known required keys with defaults and typed extra string; read each declared key through bracket and get | int, bool, string and Option wrapping |
| MAPS02 | positive | Infer T from required int, optional bool, string rest | normalized int \| bool \| string; no caller-supplied T |
| MAPS03 | positive | Person<U,infer T> with U=float and U=string | different rest type; deterministic static T for each specialization |
| MAPS04 | negative | Assign bool to known int key through put or bracket | type mismatch; no artifact |
| MAPS05 | negative | Assign int to unknown literal key with string rest | type mismatch; no artifact |
| MAPS06 | positive | Any rest does not erase known key result type | known int; unknown extra Any |
| MAPS07 | negative | Never rest and extra key | extra key rejected; no artifact |
| MAPS08 | negative | Duplicate key declarations after string escape normalization | duplicate schema key; no artifact |
| MAPS09 | negative | Multiple rest clauses or circular inferred T | invalid declaration; no artifact |
| MAPS10 | positive | Optional presence vs stored Option: missing, stored None, stored Some | three distinguishable get results |
| MAPS11 | negative | Unrestricted mutable base Map upcast | rejected; no artifact |
| MAPS12 | positive | Read-only base view; dynamic lookup on known and extra keys | Option<T>; no mutable alias |
| MAPS13 | negative | Unknown-at-compile-time key attempts wrong known-key type | checked runtime failure with state unchanged or capability rejection without artifact |
| MAPS14 | negative | remove/take required key; clear required map | no mutation; ownership retained |
| MAPS15 | negative | Bulk update includes valid first write and invalid later write | no publication; both old values and input ownership unchanged |
| MAPS16 | negative | Iterator mutable slot, borrowed alias, hook or deserialize tries to bypass schema | no invalid publication |
| MAPS17 | positive | Copy/move preserves nominal schema and typed get | correct result; moved source denied |
| MAPS18 | positive | Contextual brace Map literal with =>, required and extra keys | validated nominal or structural target |
| MAPS19 | negative | Legacy ~map/~set literal constructors | reject obsolete syntax; no artifact |
| MAPS20 | negative | Unsupported schema lowering, nested unreifiable payload or exceeded budget | fail closed; no artifact |
| MAPS21 | positive | Independent default initialization across two constructions | no shared mutable default alias |
| MAPS22 | negative | Attempt caller override of infer T or incompatible explicit Map base value type | reject before lowering |
| MAPS23 | positive | Rest union order and key declaration order permuted | same normalized inferred union; known key identity retained |
| MAPS24 | negative | Serialization or dynamic map insertion uses invalid key after decoding | validate actual key identity; preserve state |

## Backend evidence matrix

Java JVM/Native Image, LLVM native, Rust, independent Wasm browser/Node, Forge JIT/AOT, Cranelift, .NET NativeAOT, JS: all NOT_EXECUTED for these targets. Each backend must record production compiler head/root tree, target fixture digest, actual executed steps, guest stdout/exit or stable diagnostic and absence of output artifacts. Model-only and negative admission are distinct from positive execution. Require exact-tree private carrier if source CI has no runner; no tokens shared across orgs, no stale receipts, independent review before merge. Do not remove existing Map/Entry/ownership gates.

# Scalar colon switch and pipeline callable boundary (candidate, 2026-11-28)

Owner example, preserved verbatim as a design probe:

```atto
const (fnc(int) => bool) f = 5 |> |int v| -> switch over
      case 7, 8:
           return true;
       case v < 5:
          return false;
       default:
          return true;
end;

const result: bool = f();
```

## Existing contract and unresolved boundary

The current pipeline contract applies the RHS lambda to its input immediately, returning the lambda result. The annotation fnc(int) => bool denotes one required argument, while f() supplies zero. Furthermore a switch inside a real lambda is not itself a native pipeline stage; the existing explicit-subject grammar requires a subject there. Do not silently reinterpret this example as a partial application, change declared arity, or infer subject from an arbitrary outer pipeline. The exact owner source is DESIGN_PENDING until an explicit callable-binding rule is approved. Its intended computed value is true if v is bound to 5. Under ordinary eager pipeline semantics, a bool result is not a callable.

Candidate corrected ordinary callable form (subject explicit, colon switch syntax pending):
```atto
const (fnc(int) => bool) f = |int v| -> {
    do switch v over
    case 7, 8:
        return true;
    case v < 5:
        return false;
    default:
        return true;
    end;
};
const result: bool = f(5);
```

If eager evaluation is desired, use a bool binding and pipe 5 into the unary lambda instead. A deferred zero-argument closure must be explicitly declared as such; this proposal does not introduce implicit bind or partial application, nor silently turn a unary callable into a nullary one.

## Owner-confirmed imperative syntax (2026-11-28)

Both forms below have the same procedural AST and control flow.

```atto
fnc classify(int v): int {
    do switch v over
        case 7, 8: return 42;
        case -1: return 17;
        default: return 23;
    end;
}
fnc classify_braced(int v): int {
    switch v over {
        case 7, 8: return 42;
        case -1: return 17;
        default: return 23;
    }
}
```

Bare unbraced colon arms without do are invalid; never infer imperative mode from a return token. The outer opener owns its matching terminator (do/end or brace/brace); reject mismatches and preserve nested statement boundaries. The established value switch and its arrow/result annotations remain distinct. Historical arrow block compatibility is not removed by this amendment; canonical new imperative colon forms require explicit do or outer braces. Do not introduce a callable boundary or implicit allocation in either form.

Zero-GC/full-AOT target: lower scalar constant switches to typed SSA/control-flow and static read-only tables or direct branches; no dynamic Pattern objects, boxed scrutinee, runtime closures, interpreter or GC requirement for scalar dispatch. Use bounded overflow-safe table spans and signed-domain comparisons. Verify artifact imports, allocation counters scoped to dispatch, emitted IR/disassembly and actual AOT execution; absence of allocations in a host model is not backend proof. Non-Copy subjects require separately checked ownership and cleanup; no implicit copies or heap allocations.

## Restricted scalar switch profile (proposal)

Keep existing arrow and typed-result switch forms as specified by typed-match-switch-arms-v1. The new colon statement profile requires explicit do or outer braces and is an optional surface form, with comma-separated scalar constant labels as OR and boolean predicate case labels, not general Pattern binders. Case 7, 8 compares the once-evaluated subject to 7 or 8; case v < 5 evaluates a bool predicate, not equality to a bool result. Resolve labels by checked syntax and type; a bare boolean literal on a bool subject is a value label, never a predicate. Ambiguous computed boolean labels require an explicit guard marker (proposed case when condition) or a diagnostic; no bool/int coercion. A scalar constant list must be homogeneous, nonempty and duplicate-free; mixed predicate and value items in one list reject in this profile. Check all labels and bodies even if optimized away. Default is final and at most once. No implicit fallthrough; a normal statement body joins the following statement; return exits the nearest actual callable, not the switch. A value-producing switch retains existing yield and result rules. Preserve existing general switch compatibility; this restricted profile is not a breaking removal of pattern cases.

Colon statement body terminates only at the next case/default or matching end at the current nesting level, not at nested record colons, result annotations, nested switches or strings. Keep colon and arrow styles distinct in a single switch initially; malformed mixtures fail closed. Use the existing expression parser and source spans, not token-text guesses or regex. Subject elision inside a real lambda is a separate pending design question. Formatter must preserve grouping, case order and statement boundaries.

## Safe lowering and proof obligations

Evaluate subject once, then evaluate labels in source order and run at most one body. Pure, constant, disjoint scalar literal runs can be lowered to lookup tables, balanced branches, or native switch; an effectful predicate or other order-sensitive label is a barrier. Never hoist a later literal label ahead of an earlier predicate. Dense table generation requires bounded span, overflow-safe range arithmetic, a fallback edge, and no unchecked signed subtraction. Reject duplicate unconditional labels and unreachable default where proven under the existing coverage policy. Preserve exceptions, guards, ownership, cleanup, nonlocal returns and suspension restrictions. Match can lower to the same code when equivalent; neither parsing nor execution speed is guaranteed without measurement.

For an integer subset with literal labels and predicates x < k, x >= k, partition the full signed domain at every literal, literal successor and comparison boundary. Each label is constant on each partition cell. Testing one representative per cell proves equality of selected arm index between sequential reference and optimized literal-run dispatch for that fixed switch, provided arithmetic uses exact integers and predicates are pure. This does not prove the parser, compiler implementation, effectful predicates, or arbitrary predicates. The companion finite model is HOST_ONLY.

Performance gates: benchmark parse-only, checked IR generation and warmed/cold execution separately on dense and sparse cases, predicate interleaving, and equivalent match; report toolchain, exact source, sample size and timing distributions. No speed claim without results.

Cross-backend acceptance: exact owner design probe tracked separately from positive compiler targets; ordinary explicit subject and colon statement forms, multi-label, predicate order, true/false/default, nested case body, no fallthrough, once-only effectful subject, nonlocal return, malformed labels, duplicate values, bool ambiguity, callable arity/type mismatch, unsupported cases and no-artifact diagnostics. Require compiler/guest execution on each backend, not host or zero-step CI.

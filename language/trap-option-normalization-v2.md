# Trap Option normalization v2 — owner-directed amendment, 2026-12-03

**Status:** owner-selected language target; compiler and guest evidence NOT_EXECUTED. Supersedes the Option-preservation rule in [trap-result-v1.md](trap-result-v1.md) for default trap expressions only. Historical fixtures, ABI receipts and explicit checked unwrap rules are not rewritten.

## Typing

Canonical `trap! e` and migration alias `trap e` have identical semantics. Let F be the existing statically admitted ordinary throw type; let N be a nominal Option absence error (candidate name `OptionAbsentError`, final registration/ABI code pending). Use the existing lossless join_error operation. Resolve aliases and instantiated generic types before choosing a rule; do not infer Option from structural resemblance.

| Operand type | Default result type |
| --- | --- |
| T, neither outer Option nor outer Result | Result<T,F> |
| Option<T> or T? | Result<T,join_error(N,F)> |
| Option<Option<T>> | Result<Option<T>,join_error(N,F)> |
| Option<Result<T,E>> | Result<Result<T,E>,join_error(N,F)> |
| Result<T,E> | Result<T,join_error(E,F)> (existing rule) |
| Result<Option<T>,E> | Result<Option<T>,join_error(E,F)> (existing rule) |
| void | Result<void,F> |

For the ordinary Error profile, N is an Error subtype and the join is Error. A narrower F must widen losslessly where necessary; a backend unable to represent the join must reject before emitting artifacts. Do not silently coerce user errors to strings or erase nominal payloads.

Only a **direct outer Option** operand is normalized; never recurse through its payload or through an existing Result, collection, Future, or record. Preserve existing Result idempotence, including returned Err identity. This explicitly resolves the interpretation of Result<Option<T>,E> in favor of preserving its intentionally returned payload.

## Operational semantics

1. Evaluate e exactly once at the existing dynamic caller trap boundary, including ordinary cleanup. Do not speculatively execute or duplicate side effects.
2. If e completes normally with outer Some(v), return Ok(v) preserving payload ownership, borrow provenance and identity. Consume/move only as allowed by existing typing rules; no copy or allocation of payload is implied.
3. If e completes normally with outer None, return Err(N). This is a data conversion at the trap boundary, **not** a source Throw: do not invoke catch/recover, unwind again, implicitly roll back effects, or trigger supervision.
4. If e escapes with an admitted ordinary Throw, return Err(original error) with exact identity and payload. Preserve existing cleanup precedence. Raise, panic, cancellation, forced termination, host fatal and OOM bypass unchanged.
5. Non-Option operands retain v1 semantics. In particular a pre-existing Result is handled by its existing lossless join, not recursively flattened.
6. No hidden GC, boxing, implicit suspension, extra scheduler task, or mandatory heap allocation. Native AOT/zero-GC profiles may use a statically represented discriminant; prove representation and lifetime constraints independently. Unsupported profiles fail closed.

The N error discriminant must be distinct from explicitly thrown errors of unrelated nominal types, including the existing checked-unwrap error. An explicit ordinary throw of N itself need not be distinguishable by origin unless the existing Error contract requires it. Do not assign a numeric ABI code or public constructor before shared registration.

## Synchronous trapped callable follow-up (candidate)

Apply the same single-layer normalization to the statically checked body return type of a synchronous `trap fnc`. The declaration's body continues to return its declared raw type; callers (direct, qualified and function-valued) see the normalized Result signature. Select the shape using the resolved declaration, not the runtime value or call-site expected type. Apply normalization once after ordinary return shaping and cleanup. A returned Result remains idempotent; ordinary failure retains the existing capture semantics.

This extension is a candidate pending independent review and executable conformance. Unsupported suspending, async, generator, actor, generic or borrowed-return declarations must remain fail-closed until their activation/ownership and specialization obligations are proven. Do not infer permission from the synchronous reference model. A compiler-issued plan belongs to the exact checked code generation and declaration identity; structurally equal AST nodes or a different program must not acquire its plan. No nominal wire ABI code is allocated by this amendment.

## Explicit preservation and migration

The proposed spelling `trap! raw e` (and `trap raw e`) requests v1 Option-preserving semantics, returning Result<Option<T>,F> for an outer Option. **Spelling remains provisional** pending parser/formatter ambiguity review (including existing raw identifiers); do not silently reinterpret previously valid identifiers. Preserve ordinary throw capture and existing Result idempotence. Raw does not authorize catching stronger effects. Until an explicit form is implemented and verified, old typed consumers require an explicit compatibility profile or a user-authored adapter; never silently reinterpret old binaries.

Examples (illustrative, not executed):

```atto
fnc lookup(int id): int? { /* ... */ }
val a = trap! lookup(42); // Result<int, Error>: Ok(value) or Err(absence/throw)
val b = trap! raw lookup(42); // proposed: Result<Option<int>, Error>
```

Historical v1 Option-preserving fixtures must remain pinned; add v2 cases instead. Audit expected-type inference, overload selection, lambda/callable results, trap fnc, trap await, pipelines and explicit ? propagation. A contextual Result<Option<T>,E> annotation must not silently select raw semantics. Bare terminal trap statements and explicit unwrap behavior are unchanged.

## Nonescaping status-only lowering (bounded optimization candidate)

For a statically admitted, effect-free read of an existing scalar `Option<int>` local, the immediately consumed expressions `(trap! value).is_ok()` and `(trap! value).is_err()` may lower directly to checked Option-tag queries `value.is_some()` and `value.is_none()`. The canonical and legacy trap spellings share this rule. The original variable must still pass the normal lexical, ownership, schema, and discriminant checks; invalid carriers fail terminally, not as ordinary Err or a Boolean. The Result wrapper and nominal absence object are unobservable in this slice and need not be allocated. This is separate from placement of the original Option itself.

Do not generalize this rewrite to effectful operands, calls, active cleanup or suspension, escaping Result values, payload projections, Error identity/type inspection, borrowed/compound payloads, or ambiguous/unresolved types without independent proof. The nominal absence ABI is still unregistered; this optimization does not mint one. Prove semantic equivalence, one operand evaluation, and preservation of terminal failures. Native no-intermediate-allocation evidence requires actual emitted IR and executed AOT guests, not only an AST helper or an independent bit-vector model.

The separate platform-conformance v8-projection corpus pins a portable status-query guest; historical v7 bytes and all original evidence classifications remain unchanged.

An additional bounded scalar-replacement candidate (Cranelift #352) admits one statically constructed Option<int> local consumed by a direct status query as an integer conditional's predicate. The initializer may be a checked scalar Some expression or a lazy scalar conditional selecting Some/None. Eliminate the tag envelope only after complete source admission. Preserve evaluation of the selected Some payload exactly once, before either result branch, even when its payload bits are unused. A fault during initialization is outside the later trap boundary and remains terminal; a fault in the selected result arm also remains terminal. Do not evaluate the inactive initializer or result arm. This is narrower than the full v8 four-query fixture, not evidence of full backend parity. The independent evaluation-order model is in Cranelift #352; actual emitted CLIF and native execution are required for implementation qualification.

## Required conformance

See [target vectors](../conformance/trap-option-normalization-v2.json). Each requires actual compiled guest or positioned semantic rejection/no artifact; host-only model checks are not guest evidence. Cover all eleven atto-source.* targets (including JVM/Native Image and CoreCLR/NativeAOT separately). Record exact SHA/tree, toolchain, executed steps, output, negative controls and ownership/AOT evidence. A zero-step/no-runner job is NOT_EXECUTED. Reconcile platform-conformance #68, #446, #635, #642, Rust #275, LLVM #75/#908 and the checked unwrap spec #249 before publication. Do not change historical receipts.

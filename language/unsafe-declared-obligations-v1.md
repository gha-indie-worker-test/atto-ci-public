# Unsafe callables with declared obligations v1

**Status: DRAFT / NOT_EXECUTED.** This is a design target, not parser, checker, lowering or guest evidence.

It amends [unsafe blocks and unsafe callable boundaries v1](unsafe-blocks-v1.md) without replacing any of its rules. It reuses:
- the `requires` / `ensures` clause spelling and runtime semantics of [design-by-contract v1](design-by-contract-v1.md);
- the checked / report / require / certify policy vocabulary and evidence states of [gradual verification v1](../proposals/gradual-verification-v1.md);
- the callable contract record `C=(P,Q,E,R,B)` of the [unified contract IR](unified-contract-ir-v1.md) and its [refinement plan](contract-refinement-v1.md).

It implements direction D2 of the [Rattle-inspired research RFC](../research/rattle-inspired-direction-v1.md), and advances CBC02 and CBC06 of the [correct-by-construction RFC](../proposals/correct-by-construction-agent-native-v1.md). No new keyword is proposed. The one new surface element, the obligation predicate (§2), uses the existing `requires` spelling (owner decision O1, 2026-12-25), and its initial registry is fixed at five predicates (owner decision O2, 2026-12-25).

## 1. Problem

Unsafe blocks v1 says that `pub unsafe fnc read_word(...)` declares an unsafe **caller obligation**, and that callable signatures carry `requires_unsafe`. It never says what the obligation *is*. Today the obligation exists only as prose: "the author of a trusted-host unsafe component must document and preserve" aliasing, alignment, initialization and exclusivity. A reviewer cannot check prose, a compiler cannot discharge it, and an agent cannot prove it.

This amendment makes the obligation part of the callable's contract:
- an `unsafe fnc` states what its callers must establish;
- every call discharges that statement by one named route, or the program is rejected;
- the body may rely on what its callers established.

This is the property Rattle's unchecked indexer relies on: the body omits a bounds check because every caller must prove `index < length`.

## 2. Two kinds of obligation

An obligation on an `unsafe fnc` is a `requires` clause, placed exactly where design-by-contract v1 places it: after the return type and declared effects, before the body opener. A clause is one of two kinds, decided by the type of its predicate. It is never decided by a flag or an annotation.

**Executable obligation.** A `requires bool_expr;` clause, identical in every respect to design-by-contract v1:
- the predicate is a statically effect-free readonly `bool` expression;
- it is evaluated once on the callee side, after argument binding and before the body;
- it stays enabled in release and full-AOT builds unless a sound proof removes it;
- failure is the nonrecoverable `ContractViolationError` panic path, which `catch` and `trap` cannot intercept.

Examples are index and length relations, nonnegative counts, nonzero divisors, and alignment of an integer offset.

**Non-executable obligation.** A `requires` clause whose predicate is an **obligation predicate**: a typed, pure, specification-only relation drawn from a closed, versioned registry (§6). Its type is `Obligation`, not `bool`, so it cannot be evaluated at runtime, stored, compared or passed as a value. Obligation predicates cover facts that no runtime check can establish soundly.

**Spelling (decided, O1).** A non-executable obligation uses the same clause as an executable one: `requires name(args);`. There is no namespace qualifier and no separate keyword. The clause's kind follows from the type its predicate resolves to: `bool` makes it executable, `Obligation` makes it non-executable. Registry predicate names resolve only in contract-clause position. They do not shadow or reserve ordinary identifiers elsewhere, and a guest declaration cannot add to or rebind them.

**Registry `atto.unsafe.obligations.v1` (decided, O2).** The initial registry holds exactly five predicates. `T` is the element type of the `RawPointer<T>` argument. `n` counts **elements of `T`, not bytes**. A predicate whose byte extent `n * size_of(T)` overflows the target's address width is unsatisfiable, so it can never be proven. `n = 0` is permitted, but `p` must still carry valid provenance.

| Predicate | Holds at the call point when |
|---|---|
| `valid_read(RawPointer<T> p, int n)` | `n >= 0`, and the `n` consecutive `T` elements starting at `p` lie inside one live allocation reached through `p`'s provenance, and the current grant permits reading them. |
| `valid_write(RawPointer<T> p, int n)` | The same, with permission to write. `valid_write` does **not** imply `valid_read`, because write-only regions (such as some MMIO) exist. |
| `initialized(RawPointer<T> p, int n)` | Each of those `n` elements holds an initialized value of type `T`. Says nothing about access permission, so it is normally paired with `valid_read`. |
| `exclusive(RawPointer<T> p, int n)` | From call entry until return, no other live raw alias, loan, actor, task or host thread can read or write any of those `n` elements. |
| `outlives_call(RawPointer<T> p)` | The allocation and grant behind `p` are not freed, revoked, retired or moved from call entry until return, including across any suspension inside the call. |

Each predicate is evaluated against the provenance carried by the `RawPointer<T>` value itself. An integer address cast to a pointer has no provenance, so no predicate can be proven for it (unsafe blocks v1). Adding, removing or changing a predicate requires a new registry version, which invalidates every proof that cited the old one (§3). Executable conditions such as alignment of an integer offset stay ordinary `bool` clauses and are not registry predicates.

A predicate of type `Obligation` in an ordinary `bool` position, or in a clause on a safe callable, is rejected with `E_UNSAFE_OBLIGATION_KIND`. A safe `fnc` cannot declare or relay a non-executable obligation. It must discharge every obligation of the unsafe callables it calls inside its own `unsafe { }` blocks. This preserves the unsafe-blocks v1 rule that a safe public wrapper establishes the preconditions for **every** allowed call.

## 3. Discharge at each call site

Every call to an `unsafe fnc` already needs a lexical `unsafe { }` block (unsafe blocks v1, gate 1). This amendment adds a condition to that gate: **every obligation of the callee is discharged at that call site**, by exactly one of the routes below. The compiler records the route for each obligation (§7).

| Route | Applies to | When it holds | Effect |
|---|---|---|---|
| **PROVEN** | both kinds | The checker establishes the predicate at this exact call site, from facts valid at the call point (§4) | Accepted. Evidence `proven`. An executable clause's callee-entry check may be elided on this direct call edge only. |
| **CHECKED** | executable only | Not proven, and the governing policy is `checked` or `report` | Accepted. The design-by-contract v1 callee-entry check runs, and a violation panics before the body runs. Evidence `checked_runtime`. |
| **REJECTED** | both kinds | Neither route above applies | `E_UNSAFE_OBLIGATION`, no artifact. |

Consequences, by policy (gradual verification v1 vocabulary):

| Policy at the call site | Executable obligation, unproven | Non-executable obligation, unproven |
|---|---|---|
| `checked` (default) | CHECKED | REJECTED |
| `report` | CHECKED, with the unproven obligation listed in audit output | REJECTED |
| `require` | REJECTED | REJECTED |
| `certify` | REJECTED, and PROVEN additionally needs admissible independent evidence | REJECTED |

A non-executable obligation is therefore never accepted without proof under any policy. That follows the gradual-verification rule that non-executable predicates require proof or boundary rejection, and that v1 has no `assume` escape hatch.

Never acceptable:
- an `unknown`, `timeout`, `unsupported`, `error` or `not_attempted` result treated as PROVEN;
- a cached result reused after a change to the callee's contract, the registry version, the target or the caller's relevant IR;
- an obligation silently dropped at linking, inlining, optimization or hot reload;
- an unproven executable obligation turned into an optimization axiom.

## 4. Where facts come from

A call-site proof may use only facts that hold at the call point. Valid sources:
1. **Dominating checks and guards** in the caller, under the relational and interval rules of gradual verification v1 §8 (same SSA value, strict ordering, invalidated at merges and on alias change).
2. **Postconditions of earlier calls**, when the result is unchanged since. This includes the `ensures` clauses of host grant APIs: a validated `NativeRegionGrant` accessor whose declared contract ensures `valid_read(result, self.length())` discharges that obligation for the returned pointer.
3. **The enclosing `unsafe fnc`'s own `requires` clauses**, inside its body. Executable clauses hold on the successful continuation of the entry check (or by proof). Non-executable clauses hold because every admitted call site discharged them (§3). This is how the body relies on its preconditions instead of rechecking them.

Facts are invalidated by:
- any write to, or loan of, the memory or places they mention;
- any call with an unknown or broader effect summary over those places;
- `await`, `select` or any other suspension point;
- cancellation edges, restart, hot reload or migration;
- the end of the lexical scope that established them.

A nested lambda, callable or actor declaration does not inherit the enclosing callable's facts, just as it does not inherit unsafe permission (unsafe blocks v1).

A proof of an obligation is not a grant. Discharging every obligation satisfies only the obligation part of gate 1. Gate 2 (an independently validated, least-privilege, nonforgeable host grant) is unchanged and still required. A grant, in turn, discharges an obligation only through the declared `ensures` of the API that issued or validated it, never because a grant value is in scope.

## 5. Indirect calls, values and overrides

- Taking an `unsafe fnc` as a value, storing it, or calling it through dynamic dispatch, a callback or an imported function value is rejected with `E_UNSAFE_CALL` in v1. The obligations would otherwise reach a call site that cannot see them. A callable type that carries the full contract is open decision O4.
- A replacement, override or hot-reload successor of an `unsafe fnc` must refine its contract under the refinement plan: the original precondition implies the replacement's (no strengthened obligations), and the replacement's postcondition implies the original's. Adding an obligation is a breaking change (`E_UNSAFE_CALL` at replacement), and dependents' evidence is invalidated.
- Generic specialization and inlining keep each obligation and its discharge route attached to the original call site.

## 6. Raw host intrinsics carry their contracts

The raw operations admitted by unsafe blocks v1 (`unsafe.memory`, `unsafe.ffi`, `unsafe.mmio`, `unsafe.intrinsic`) are reached only through host intrinsic declarations. Under this amendment **each such declaration states its obligations and postconditions** in the same clause form. Those clauses are **trusted assumptions**: the place where AttoLang's correctness rests on something it does not check.

- An intrinsic with no declared contract cannot be called from guest code. The call is rejected with `E_UNSAFE_OBLIGATION`, even inside `unsafe { }`, under every policy.
- Guest code cannot declare an intrinsic, add or weaken an intrinsic's contract, or introduce a new obligation predicate. The registry and the intrinsic contracts belong to the trusted host profile and are versioned with it.
- Every intrinsic contract, and every obligation-predicate definition, is listed as `ASSUMED` in the release trusted-base manifest proposed in direction D4 of the Rattle RFC. The listing gives the exact registry version and the declaration digest.
- An FFI declaration's contract is likewise an assumption about foreign code. No theorem covers what the foreign code does. Reconciliation with the foreign-contract drafts is tracked in §10.

## 7. Diagnostics and evidence

Proposed additions to the unsafe-blocks v1 diagnostic families:
- `E_UNSAFE_OBLIGATION`: an obligation of the callee or intrinsic is not discharged at this call site. Report the callee, the clause, the attempted route, the evidence state (`refuted` with a counterexample, `unknown`, `timeout`, `unsupported`), and the policy that applied.
- `E_UNSAFE_OBLIGATION_KIND`: an `Obligation`-typed predicate used where `bool` is required, or declared on a safe callable.

Existing codes keep their meaning: `E_UNSAFE_CONTEXT`, `E_UNSAFE_CALL`, `E_UNSAFE_GRANT`, `E_UNSAFE_DOMAIN` (a proof never lifts the TenantVM and untrusted-actor denial) and `E_CONTRACT_UNSUPPORTED`. A compiler that does not implement this amendment rejects any `unsafe fnc` carrying a non-executable clause with `E_CONTRACT_UNSUPPORTED` and no artifact, and must not ignore the clause. The `ATTO-E-*` naming in the [diagnostic registry](../contracts/diagnostic-registry-v1.json) is not reconciled here (O5).

For every obligation at every call site, the typed IR records:
- a stable obligation ID;
- the call-site span;
- the clause and registry version;
- the discharge route;
- the evidence state;
- the policy;
- the checker identity;
- the dependency digests (callee contract, intrinsic declaration, IR hash).

A recorded route is not a certificate. `certify` needs separately admissible evidence.

## 8. Example

```atto
// TARGET SYNTAX — NOT YET EXECUTED AS AN ATTO GUEST.
// Clause spelling is design-by-contract v1; `valid_read` is a registry v1
// obligation predicate (§2); `raw_load` is an illustrative
// host intrinsic declared `requires valid_read(base, n); requires i >= 0; requires i < n;`.
pub unsafe fnc read_at(RawPointer<int> base, int index, int length): int
    requires index >= 0;
    requires index < length;
    requires valid_read(base, length);
{
    unsafe {
        // All three intrinsic obligations are discharged from read_at's own clauses (§4.3).
        return raw_load(base, index, length);
    }
}

pub fnc first_word(NativeRegionGrant grant): int {
    // The grant API's declared contract ensures valid_read(result, grant.length()).
    val RawPointer<int> base = grant.checked_ptr();
    val int length = grant.length();
    unsafe {
        // valid_read: PROVEN from the checked_ptr postcondition (§4.2).
        // index >= 0: PROVEN (literal).
        // index < length: not proven (length may be 0): CHECKED under `checked`,
        // REJECTED under `require`.
        return read_at(base, 0, length);
    }
}
```

A dominating `length > 0` guard around the block makes `0 < length` provable from the dominating guard, and the call is then admitted under `require`. Moving `grant.checked_ptr()` before an `await` invalidates the `valid_read` fact (§4), so the call is rejected under every policy.

## 9. Conformance targets

The [target registry](../conformance/unsafe-declared-obligations-v1.json) lists 20 cases. Every case is `not_executed`, and every backend is `not_executed`. Acceptance cases RA04–RA07 of the Rattle RFC are rows `udo_proven_accepted`, `udo_unprovable_strict_rejected`, `udo_checked_guard_traps` and `udo_intrinsic_without_contract_rejected`. The rest cover:
- non-executable obligations under `checked`;
- grant postconditions;
- suspension and mutation invalidation;
- byte-extent overflow and integer addresses without provenance (registry v1 rules, §2);
- nested-callable and indirect-call negatives;
- solver `unknown` and `timeout`;
- vacuous (contradictory) obligations, which are diagnosed and never credited as proven;
- `Obligation` / `bool` kind errors;
- override strengthening;
- the TenantVM denial being unaffected by proof;
- fail-closed rejection on unsupported backends.

These are illustrative fragments, not runnable fixtures. Positive guest runs, negative no-artifact runs and runtime-panic runs need exact compiler head, artifact digest and nonzero-step runner evidence per backend, as unsafe blocks v1 §"Negative-first conformance" requires. Rollout follows the unsafe-blocks stages:
- **G0:** reject.
- **G1:** parse and check the clauses, with discharge diagnostics in trusted profiles.
- **G2:** grant-backed lowering with recorded evidence.

## 10. Overlap and reconciliation

The open drafts below touch adjacent ground. This amendment does not duplicate their scope; reconcile before any of them becomes normative:
- [#1032](https://github.com/atto-lang/atto-spec/pull/1032) distinguishes static proof, checked runtime predicate and trusted assumption in general. This amendment is the instance of that three-way split for `unsafe`: PROVEN, CHECKED, and ASSUMED intrinsic contracts.
- [#1057](https://github.com/atto-lang/atto-spec/pull/1057) and [#995](https://github.com/atto-lang/atto-spec/pull/995) cover foreign ABI and FFI callable contracts. Their foreign contract records should be expressible as §6 intrinsic contracts, with the same `ASSUMED` listing.
- [#980](https://github.com/atto-lang/atto-spec/pull/980) covers proven, checked and assumed obligations and proof invalidation. The §7 evidence record should match its schema once that schema exists.
- [atto-source.rs#516](https://github.com/atto-lang/atto-source.rs/pull/516) prototypes the design-by-contract v1 executable clauses. Executable obligations here add no new parsing beyond that slice; non-executable clauses must stay `E_CONTRACT_UNSUPPORTED` there until G1.

## 11. Owner decisions

Decided (2026-12-25):
- **O1, clause spelling:** plain `requires name(args);`, with the kind decided by the predicate's type (§2). Rejected alternatives: a qualified namespace such as `requires unsafe.valid_read(p, n);`, which adds noise to every clause without adding safety, since the `Obligation` type already separates the kinds; and a distinct clause keyword, which would be a new keyword the amendment otherwise avoids.
- **O2, initial registry:** the five predicates of registry `atto.unsafe.obligations.v1` in §2, with `n` counted in elements of `T` and an overflowing byte extent unsatisfiable. Rationale: elements match how `RawPointer<T>` is indexed, and byte-level obligations can be added in a later registry version if FFI needs them.

Still open:
- **O3:** whether a guest `unsafe fnc` may state a **non-executable `ensures`**, such as returning initialized memory. If so, it must be proved under `require`, and the question is what discharges it under `checked`. This draft allows non-executable `ensures` only on host intrinsic and grant API declarations.
- **O4:** a callable type carrying a full contract, so that unsafe callables can be passed as values.
- **O5:** final diagnostic identifiers, and reconciliation with the `ATTO-E-*` registry naming.
- **O6:** whether `report` should also list executable obligations that were proven, for review coverage, or only unproven ones.

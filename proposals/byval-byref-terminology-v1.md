# Parameter passing and a candidate direct ABI constraint

**Draft decision for AttoLang. Guest and ABI qualification NOT_EXECUTED.**
Keep ordinary calls unchanged. The proposed opt-in ABI profile adds only contextual `byval`.
It reserves no global keyword and adds no `byref` mode.

## What does the callee need?

For synchronous functions and methods, use the
[borrow-default profile](../language/implicit-argument-borrow-v1.md).
Primitive value scalars already pass by value. An ordinary nonprimitive
parameter borrows the argument. The caller may omit `borrow!` on a read.
Adding `byref` to say the same thing would give one loan two names
without providing a new guarantee.

For a writable, copyable Point with an integer field x, consider these
independent calls starting with x equal to 4.

```atto
fnc read_x(Point p): int { return p.x; }
fnc increment(mut Point p): void { set p.x += 1; }
```

| Call | Observable result |
| --- | --- |
| `read_x(p)` or `read_x(borrow! p)` | Returns 4. The caller retains p. |
| `read_x(copy! p)` | Returns 4 from a loan of a fresh shallow root. |
| `increment(mut p)` | The caller observes 5 in the original Point. |
| `increment(p)` | Reject for missing explicit mutable access. |
| `val q = copy! p;` then `increment(mut q)` | q.x becomes 5 and p.x stays 4. |

`mut` permits writes through the current binding. `rebind` permits
replacing that local binding with `set p <- replacement;`. Combined as
`rebind mut Point p`, a write before replacement affects the incoming
Point. A later write through a distinct replacement affects that replacement.
The caller's variable still names the original. An unused `rebind` requires
no extra reference cell.

Ordinary processing needs no ownership annotation in the signature.
The caller chooses a compatible action under the
[ownership vocabulary](../language/ownership-vocabulary-v1.md).
As in [draft #1012](https://github.com/atto-lang/atto-spec/pull/1012),
`copy!` and `copy!!` are expressions, never formal modifiers. A shallow
copy may retain permitted nested aliases. A deep copy requires its own
proof. Neither implies a particular machine calling convention.
`take!` still requires a consuming contract in the current profile.
`share!` requires compatible shared ownership and cannot confer exclusive
access. No caller action upgrades a read-only declaration.

## When would byval add a guarantee?

A [reference-free Struct](../language/primitive-object-storage-java-llvm-v1.md)
can travel in registers while the checker still enforces a loan.
Conversely, a copied aggregate can travel via the address of the copy.
Ordinary code needs neither a guarantee about the address nor a promise
about the register count.

Consider a binding to a native routine whose published ABI takes two
coordinate components directly. A compiler upgrade that substitutes a
pointer to a temporary could break separately compiled callers even if
all inlined tests pass. A checked declaration can make this mismatch a
compile-time error. If the existing foreign signature already enforces
that exact layout, use it alone.

### Direct aggregate ABI v1

```atto
fnc read_x(byval Point p): int { return p.x; }
```

This replaces the example declaration above. The promise applies at the
declared machine call boundary. It gives the callee no new rights over p.
An ordinary call and an explicit read borrow have identical loan checks.
A call-site copy still lends its own temporary. A transfer or shared-owner
argument cannot satisfy this loan by silently discarding its ownership mode.

1. Recognize one contextual `byval` before a named type-first formal
   on a synchronous function or explicit method parameter. Recognize the
   marker only in a complete modifier, type and name sequence. Preserve identifiers named `byval`. The canonical form is
   `[rebind] byval [borrow!] T name`. Allow `rebind` only for a local
   parameter binding in a definition. An explicit read marker has the
   same signature as the implicit one. Reject reordered or conflicting
   modifiers, including consuming formals.
   Preserve the marker on formatting. Exclude receiver annotations,
   variadic and asynchronous calls, and unresolved generic layouts.
2. Admit only a proven fixed-layout, reference-free, identity-free,
   trivially copyable nonempty aggregate with no drop obligations.
   Verify every nested field after substitution. Exclude pointers,
   handles, interior mutability and unverified layouts. A shallow-copy
   witness alone is insufficient. Keep the ordinary read loan, argument order, lifetime and alias checks.
   Reject address-dependent uses and escaping views of local materializations.
   Reject `byval mut`, including qualifier aliases, because a private
   value cannot generally preserve caller-visible writes. No copy-back.
3. Classify the complete lowered signature, including receiver, hidden
   return storage, preceding arguments and the selected calling convention.
   Use the declared target layout and ABI version. Never infer the result
   from a size threshold, the host ABI or a type-only cache.
   At the declared boundary the target ABI must carry the aggregate
   components directly in registers or by value in argument stack slots.
   Passing an address to caller storage or a temporary fails this check.
   Internal spills, local materialization and inlining remain legal.
   Registers plus stack slots are legal if the ABI specifies that split.
   A backend IR attribute alone cannot establish the machine ABI.
   Do not change calling conventions, flatten a foreign signature or insert
   a pointer-taking adapter at the promised boundary to force success.
4. Preserve the constraint and target layout in exported metadata and
   check both ends, including indirect calls and overrides. Reject a
   mismatch before linking. Compare the mode, ABI, field offsets,
   widths, alignment and complete argument classification. For foreign
   imports require a trusted matching declaration. A symbol name alone
   cannot verify the remote implementation. Changing the constraint requires ABI review.
   It creates neither a new Point type nor an overload discriminator.
   Reject duplicate declarations differing only in this marker. Never erase
   it on conversion to a callable type that cannot carry its contract.
   Reject unsupported targets and invalid combinations before emission.
   Never silently fall back to indirect passing.

No `byref` counterpart is proposed. An ABI requiring an actual pointer
needs an independently checked pointer contract. Ordinary borrowing
provides no stable address guarantee. Keep `ValueOf<T>`, `nptr`, `&`
and `*` out of parameter-mode syntax.

## Native witness and decision table

Run [the host probe](byval-abi-witness-v1.sh) from the repository root
with `sh proposals/byval-abi-witness-v1.sh` on Linux x86-64 with GCC.
It separately compiles a C caller and assembly observers at the machine
boundary. Pair contains two unsigned 64-bit integers at offsets 0 and 8
with alignment 8. The following expectations concern this layout only.

| Complete input sequence | Observed entry locations | Proposed decision |
| --- | --- | --- |
| SysV AMD64, Pair | RDI and RSI | Accept direct |
| SysV AMD64, five unsigned 64-bit integers then Pair | Stack at entry RSP + 8 and + 16 | Accept direct |
| Microsoft x64 convention, Pair | RCX holds an address | Reject indirect |

The [Microsoft x64 calling convention](https://learn.microsoft.com/en-us/cpp/build/x64-calling-convention?view=msvc-170)
requires indirection for this aggregate. The probe uses GCC's `ms_abi`
on Linux. Success in the last row means the probe observed indirection.
An Atto compiler accepting that row under `byval` would fail qualification.
A host probe cannot establish Atto code generation or Windows execution.

## Caller compatibility and qualification scope

For the proposed strict profile, resolve the signature before checking
arguments. A bare name and `borrow!` request read access. A mutable
loan requires a mutable formal and an explicit mutable argument. Reject
a mutable marker on a read-only destination in this profile. This is
a proposed strict matching rule for review, with no change to legacy
profiles. Rebinding leaves the entry checks unchanged.

For an eligible direct parameter, `copy! p` lends the independently
owned temporary only if shallow copying is legal. `copy!! p` additionally
requires the deep-copy proof. Evaluate once, retain the temporary
through the loan and clean it up exactly once on every exit. Passing
the fields directly cannot shorten the loan on the source of a bare
argument. In particular an earlier direct read followed by a conflicting
write in a later argument is invalid even if an optimizer preloads both
fields. Neither marker means register-only passing.

The [200 target cases](https://github.com/atto-lang/atto-platform-conformance/pull/2404)
use a writable owned Pair as input. The [LLVM experiment](https://github.com/atto-lang/atto-source.llvm/pull/2504)
covers the 30 ABI decisions only. For the SysV AMD64 fixture a final
two-u64 Pair after zero through four u64 operands fits in registers.
At five through nine preceding u64 operands the entire Pair goes on
the stack. The candidate rejects Microsoft x64 indirection and unknown
profiles. The prefix count rule is specific to this signature family.
It cannot classify mixed scalar types or arbitrary receivers.

## Evidence required before adoption

- Run the table for both functions and methods. Check that a read-only
  writer fails even when uncalled. Exercise both paths of conditional
  rebinding and verify which object each write reaches.
- Compare ordinary and direct calls with a later argument that tries to
  mutate the loaned Point. Both must reject the conflict even when the
  first argument has already been loaded into registers.
- For the candidate, compile caller and callee separately without inlining.
  Check both directions against an independent native fixture using
  distinct coordinate values. Inspect the actual call boundary and verify
  field order, widths and locations against the named target ABI.
- Require negative controls for an indirect-only aggregate, a reference
  field, a mutable loan, a borrowed result into temporary storage, duplicate
  markers, an unsupported target and conflicting imported metadata.
  Record the diagnostic stage and absence of a runnable artifact.

A compiler claiming this profile must reject unsupported or unprovable
boundaries before code generation, even for unused or fully inlined calls.
Report the parameter, target, convention and failed requirement. A later
import conflict must prevent final linkage. Keep ordinary representation
selection unchanged outside the profile.

## Bounded SysV placement proof

Run `z3 proposals/direct-pair-sysv64-v1.smt2` from the repository root.
The [model](direct-pair-sysv64-v1.smt2) checks both field indices for
zero through nine preceding integer slots and a final two-u64 Pair.
It compares whole-aggregate allocation with the candidate prefix threshold.
Register slots occupy indices 0 through 5. Stack slot 6 begins eight bytes
above the entry stack pointer.

Expect exactly `sat sat unsat unsat`. The first two queries establish a
nonempty domain and expose a faulty split at five preceding arguments.
The last two search for placement errors, overlaps, splits and misaligned
or out-of-bounds stack loads. A timeout or unknown result is inconclusive.
Changing the threshold by one in either direction or moving the stack
base by one slot must invalidate the expected results.

The model checks abstract locations only. The independent C peer in
[LLVM run 52130137498](https://github.com/atto-lang/atto-source.llvm/actions/runs/52130137498)
exercised the opt-in compiler path at commit
`ec44eb0ea6ea5251c304e916533555704d355a6a` with 1,064 native calls, 15
rejections and equivalent IR for unused rebinding and explicit read
borrowing. This evidence is limited to the field-read profile on Linux
x86-64. General ownership checks and cross-backend parity remain open.

## Parameter combinations and private writes

The ABI request, access authority and binding reassignment are independent.
For a reference-free Point with x = 4 and a distinct replacement with x = 17,
the following are the v1 expectations.

| Formal | Field write | Local replacement | Required direct ABI |
|---|---|---|---|
| `Point p` | rejected | rejected | no |
| `rebind Point p` | rejected | allowed | no |
| `mut Point p` | through the caller's mutable loan | rejected | no |
| `rebind mut Point p` | through the current mutable loan | allowed with compatible authority | no |
| `byval Point p` | rejected | rejected | yes |
| `rebind byval Point p` | rejected | allowed with a compatible live loan | yes |
| `mut byval Point p` | invalid v1 formal | invalid | invalid |
| `rebind mut byval Point p` | invalid v1 formal | invalid | invalid |

A conforming implementation rejects both orders of the conflicting
modifiers in v1. An automatic choice of direct placement must preserve
observable writes, identity and loan lifetimes. A fixed read loan may be
forwarded but never returned as an escaping reference to local storage.

```atto
fnc choose_x(u64 flag, rebind byval Point p, byval Point next): u64 {
    if flag eq 1 do
        set p <- next;
    fi
    return p.x;
}
```

The result is 17 for flag 1 and 4 for flag 4294967297. Neither Point
changes. The latter guard catches accidental truncation to 32 bits.

### Proposed extension for a future profile

Reserve a decision on `mut byval T p` and `rebind mut byval T p` for
a separately versioned extension. Under this proposal only a caller's
explicit independent copy can initialize a private writable root. The
callee may write its own fields, never write back to the argument, and
never return an address into the private root. Reassignment would require
another independent value, with the same lifetime checks. A read borrow,
a mutable loan, or a shallow copy with shared writable backing cannot
supply that authority. Exclude handles, references, identity and cleanup
obligations. A future implementation must demonstrate that changing the
private x from 4 to 5 leaves the original at 4, including on exceptional
exit. Until then use the explicit local copy and mutable call shown above.

## Eligibility and automatic placement

For each concrete instantiation, walk all fields after resolving type
aliases. Reject cycles by value, unresolved type parameters, opaque
representations and types with identity, references, interior mutation
or destruction obligations. Reject the entire aggregate on any ineligible
descendant. Repeated use of a previously checked field type is legal.
An implementation may bound this walk and must diagnose exhaustion
before emitting a direct entry point. Check size, offset and alignment
arithmetic for overflow. Never read padding as a field.

The layout description records every field path, offset, representation
and alignment. Two paths ending in the same field name can denote
different locations. Preserve nominal type identity even when these
descriptions have the same shape. Layout eligibility alone does not
determine whether the target admits the complete signature.

### Two-word nested witness

```atto
define struct Cell as
    u64 n;
end

define struct Point as
    Cell x;
    Cell y;
end

fnc read_x(Point p): u64 { return p.x.n; }
fnc read_y(byval Point p): u64 { return p.y.n; }

fnc sum(byval Point p): u64 {
    return read_x(p) + read_y(p);
}
```

For the SysV AMD64 two-word profile, the two leaves are at offsets
0 and 8 with alignment 8. A missing final projection, an unknown member,
an unresolved field type or a recursive definition fails admission.
The LLVM pilot bounds this witness to four nesting edges and 16 structs.
These are implementation limits. More general layouts need their own
classification and interoperability evidence.

### Optimization contract

An unmarked read loan can use the same physical operands as an explicit
direct formal when the target and callable boundary permit it. Elision
must preserve argument evaluation count and order, alias exclusions,
checked arithmetic failures, destruction order and exceptional exits.
A local replacement selects the new loan for subsequent reads. It cannot
shorten a live loan that a later operand still uses. A compiler may reuse
a materialized representation across two read-only calls only while its
value is unchanged and neither call can retain it. Eliding a field or
rewriting a signature across separately compiled calls requires a matching
verified boundary on both sides. Keep the published ABI intact.

### Integer aggregates of three through eight words

The extended SysV AMD64 witness accepts one root with two through
eight contiguous, naturally aligned u64 leaves. Its size is eight times
the number of leaves. Leaf i has offset 8i in declaration order.
A second aggregate has the same nominal type. There are zero through
nine leading integer arguments and no hidden arguments.

* A two-word aggregate takes two available integer registers together
  or occupies two argument stack slots. Recompute availability for the
  second aggregate after placing the first.
* An aggregate with three through eight integer words occupies consecutive
  argument stack slots even if integer registers are available. Passing an
  address instead violates the direct contract.
* Read-only forwarding can reuse a local decomposition when no call
  can write or retain the incoming root. Rebinding selects a complete
  root, including its last field.

The [bounded placement model](byval-integer-layout-v2.smt2) compares a
whole-argument allocator with the two placement predicates. Run
`z3 proposals/byval-integer-layout-v2.smt2`. Expect
`sat sat sat unsat sat`. The fourth query searches for a mismatch,
overlap, split or out-of-bounds slot. Changing either the three-word
cutoff or the second register threshold must expose a counterexample.
The independent native C caller checks actual assembly-level behavior.
Neither result covers mixed floating-point classes, packed fields or
other calling conventions.

```atto
define struct Point as
    u64 x;
    u64 y;
end

fnc distance_squared(byval Point p): u64 {
    return p.x * p.x + p.y * p.y;
}

fnc calculate(Point p): u64 {
    return distance_squared(p);
}
```

For this checked arithmetic example, (3, 4) gives 25. The first
multiplication overflows for (4294967296, 0). For (4294967295,
4294967295), the individual products fit and the addition overflows.
An optimizer must preserve both failure paths and source evaluation order.

# First-class regex patterns v1

Status: language-owner-directed TARGET (2026-12-15), not compiler or guest certification. The owner selected the contiguous constructor `regex!` rather than bare `regex`. The additional interfaces below are design targets, not evidence of implementation.

## Surface and typing

```atto
const Pattern p = regex! digits;
const Pattern[] ps = [on 5, is int, regex! digits];
```

Here digits is an immutable, validated Regex value. The operand is evaluated exactly once and the resulting Pattern owns or safely retains its program under ordinary ownership rules. No implicit stringification, host reflection, execution of user code inside the pattern, or hidden lexical bindings. Non-string subjects do not match. Use the canonical string type and existing pattern-position grammar; literal raw-string spelling and constructor precedence must be reconciled with the grammar before implementation. Constant regex source is compiled at build time; malformed or unsupported constant source is a diagnostic. Runtime source compilation is separately fallible, never an unchecked panic implied by the bang. This is distinct from compile-time-only std.pattern.SeqPart<T>; neither converts implicitly to the other.

## Closed guest constructor profile

This candidate profile records the interoperable subset exercised in
atto-platform-conformance #2482. It leaves the general raw literal and
runtime compilation APIs open.

```atto
const Regex digits = Regex("\\d+");
const Pattern stored = regex! digits;
const Pattern[] ps = [on 5, is int, stored];

define pub fnc classify(int n): int {
  const string s = @|${n}|;
  return match<int> s over
    ps[2] -> 42,
    _ -> 0
  end;
}
```

The initializer is a constant call with exactly one quoted Atto string.
Decode the string once before parsing its regular expression. Thus the
two source backslashes above deliver one backslash to the regex parser.
The digit escape denotes ASCII 0 through 9. The constructor accepts
neither a second flags argument nor inline mode switches in this subset.
Multiline mode and line anchors are unavailable. Dot consumes one Unicode
scalar other than LF or CR. A newline in the input never changes the
whole-string acceptance rule.

The contiguous contextual constructor `regex!` requires following
whitespace and a previously declared Regex identifier. It creates one
descriptor before the surrounding array or arm is formed. An indexed
constant descriptor retains the selected element's domain and identity.
The example returns 42 for zero and positive integers, and 0 for negative
ones, including the signed minimum.

An atom may carry a single repetition operator followed by one optional
lazy marker. Reject stacked operators such as `a**`, `a???` and `a{1}*`.
A grouped expression may be repeated, as in `(a*)+`. Empty acceptance
and ordered alternatives still require checking the end of the subject.
An invalid constant must prevent artifact emission.

This guest profile provides no evidence for arbitrary descriptor escape,
function arguments or returns, capture binding, or dynamic construction.

## Matching

Full-string acceptance is the default, including the empty string where the language admits it. Search, iteration and capture extraction are separate explicit operations. Regex captures never introduce variables without ordinary explicit bindings. Borrowed captures cannot outlive their input; optional groups differ from participating empty groups. Freeze Unicode version, scalar alphabet, flags, character classes, case folding, newline semantics, capture priority and serialized format before claiming backend parity. Reject malformed encodings at admission under canonical string rules; never normalize silently or delegate to host regex defaults.

The first portable profile is regular-language syntax only: literals, concatenation, alternation, classes, bounded/unbounded repetition; advanced flags, Unicode classes and captures require explicit conformance. No backreferences or arbitrary lookaround in this profile. Use a bounded nonbacktracking engine. Compilation, execution, memory and proof budgets are separate, cumulative under composite patterns. Exhaustion must be observable as an error or unknown proof result, never a successful match or ordinary mismatch. Specify how checked failures propagate through match and composition before accepting source. Avoid hidden allocations in core with validated precompiled programs and caller-supplied scratch; alloc owns dynamic construction; std provides streaming/search facilities. Mini availability remains separately gated.

## Formal obligations

For complete deterministic automata A and B over the same partitioned finite alphabet, product states are pairs; the transition on a symbol applies both component transitions. By induction on word length, each reachable product state equals the two independent runs. Intersection emptiness tests accepting A and B; inclusion A subset B tests emptiness of A and not B; union universality tests emptiness of neither; equivalence tests emptiness of exclusive-or. A reachable accepting pair produces a counterexample; if the entire reachable product has been explored and no accepting pair exists, the tested language is empty. A reachable witness has a shortest path of at most |Q_A|*|Q_B|-1 transitions. Unknown is required if exploration is incomplete, including state/time/memory limits; unknown never licenses exhaustive or unreachable-arm diagnostics. These claims concern Boolean language acceptance, not captures, effectful guards, dynamic runtime patterns or compiler refinement.

The companion executable model enumerates all complete two-state binary DFAs with initial state zero, all pairs, and all four predicates, compares reachability with independent word enumeration through length three, validates witnesses and tests zero proof budget. This finite exhaustive check is not a proof of arbitrary parser, Unicode, NFA, capture or native execution correctness. The above induction is the general abstract product argument; refinement remains outstanding.

## Acceptance gates

- Exact constructor spelling, mixed Pattern array, operand type and once-only evaluation; preserve legacy value/type and fragment patterns; reject unsupported syntax explicitly.
- Full vs substring; empty string; non-string; non-ASCII scalar and normalization; malformed source and dynamic compilation error; unsupported feature and budget failure; no hidden capture binding; lifetime and ownership checks.
- Ordered-match arm behavior; regex intersection, inclusion, coverage and unknown; guard and dynamic-pattern cases never treated as static proof; verify counterexample replay.
- Canonical IR/program schema and Unicode tables; independent reference interpreter and backend differential tests; real compiled guests, negative no-artifact cases and exact-head evidence for Java, LLVM, .NET, Wasm, Forge, Rust, JS, Cranelift, HDL and other supported profiles. Unsupported profiles fail closed. Do not count source-only checks or zero-step CI as parity.

## Epsilon-NFA determinization proof and bounded verification

Let E(S) denote the least set containing S and closed under epsilon transitions.
For each word w, let R(w) be the states reachable from the initial state by a
path spelling w (ignoring epsilon transitions). Initially R(empty) = E({start}).
For every symbol c, R(wc) = E(union of delta(q,c) for q in R(w)): split a path
at its final consumed symbol; conversely concatenate any such prefix, symbol
edge and epsilon suffix. Induction on word length therefore proves that the
subset machine stores exactly R(w). Acceptance is intersection with the NFA
final-state set, including for the empty word. The empty subset is a valid
rejecting sink. Epsilon cycles terminate because closure monotonically grows
within a finite state set. A complete determinized machine has at most 2^n
states; that upper bound is not an allocation or time guarantee.

Budget admission must happen before retaining a new subset. If construction is
incomplete, return UNKNOWN (or a typed compilation error for executable
construction); no partial executable DFA may escape. A proof budget does not
authorize ordinary mismatch. This abstract proof assumes a fixed finite
alphabet and valid transition relation, and proves Boolean acceptance only.

The companion `verification/regex-bang-epsilon-nfa-model.cjs` enumerates all
16,384 binary two-state epsilon-NFAs with fixed start state. It compares 245,760
word outcomes with independent (state, input-offset) graph reachability through
length three, exercises 81,920 construction-budget cases (0 through 4), and
checks 30,848 incomplete cases do not expose rows. The word comparison is
bounded, unlike the induction argument above. Neither establishes parser,
Unicode, capture priority, resource-accounting refinement, or guest parity.

Source-free checks: `node verification/regex-bang-dfa-model.cjs` and
`node verification/regex-bang-epsilon-nfa-model.cjs`.

## Independently checkable product certificates

A proof producer need not be trusted. For a product predicate P, an emptiness
certificate is a set S of valid product states containing the initial pair,
closed under every alphabet transition, and containing no pair satisfying P.
By induction on word length, every reachable pair belongs to S; hence P is
unreachable. S may overapproximate reachable states without compromising
soundness. Conversely, a witness certificate is a word whose two independently
replayed component runs end in a pair satisfying P. Reject malformed
certificates, invalid state/symbol IDs, incomplete closure, unknown results,
and mismatched automata/predicate identities. A certificate must be bound to
the exact validated automata, alphabet, predicate and semantic profile; the
finite model passes those directly to the checker, not via a wire format.
Production checkers need their own checked resource limits; checker exhaustion
is UNKNOWN, never an accepted proof.

The companion `verification/regex-bang-product-certificates.cjs` checks all
16,384 two-state binary DFA pair/predicate combinations: 8,846 witnesses and
7,538 emptiness certificates. It independently examines 262,144 candidate
invariant subsets and rejects 114,688 malformed certificate cases. It also
rejects 34,668 UNKNOWN results from insufficient producer budgets. The
abstract induction above is general; the executable checks are finite and
do not establish production compiler or capture correctness.

## Integration with existing first-class Pattern rules

This is an additive extension of [first-class Pattern values](first-class-pattern-values-v1.md)
and [direct pattern arms](direct-pattern-match-arms-v2.md). It must not turn
ordinary proof-checked match into an implicitly ordered match. Only explicit
match first admits overlapping patterns with source-order priority; ordinary
match still requires the existing disjointness/exhaustiveness rules. Static
regex certificates apply only to their admitted string domain. A heterogeneous
Pattern array retains its per-element descriptor identity; type/domain
admission follows existing checked application rules, with no string coercion.
A non-string value in a valid heterogeneous descriptor evaluation is a
nonmatch, not permission to bypass static subject-domain diagnostics.
A reached descriptor construction or resource failure propagates; it is
not fallback. Later arms must not execute after successful ordered selection.
Runtime descriptor storage/escape, cross-actor transfer and capture APIs
remain subject to the existing independent ownership and AOT gates.

## Candidate portable Boolean DFA profile

The initial portable representation is a validated immutable logical record,
not a frozen wire ABI: version 1, profile scalar-full-v1, start state, sorted
inclusive scalar intervals, rectangular state-by-interval transition table,
and one Boolean accepting flag per state. Intervals partition exactly
U+0000..U+D7FF and U+E000..U+10FFFF; surrogate code points are excluded.
Reject gaps, overlaps, reversed intervals, unknown versions/profiles,
out-of-range targets, non-Boolean flags, and inconsistent table lengths.
Check state, interval and checked table-cell limits before allocation.
The finite host model uses candidate limits 4096 states, 4096 intervals,
1048576 cells; these are not fixed language limits. Native implementations
must check byte-size arithmetic separately. Validated program storage must
be immutable or protected by ordinary ownership; no mutable caller alias
may invalidate admission.

Each scalar selects exactly one interval by binary search, then one validated
transition. By induction on the number of consumed scalars, the stored state
is the DFA state after that prefix. Accept only at end-of-input; prefix
acceptance cannot prune alternatives in a prioritized NFA used for full
matching. One scalar transition consumes one logical step; charge decoding,
lookup, construction, memory and proof costs separately in production.
The model does not implement canonical string admission, cumulative composite
budgets, captures, flags, source parsing, wire serialization, or no-allocation
execution. A non-string or invalid scalar is distinct from an ordinary
mismatch in the interpreter; the surrounding heterogeneous Pattern dispatcher
applies the existing domain rules. For malformed input after a budget failure
the model reports the first observed failure; production canonical String
validation occurs at its existing boundary.

The executable model `verification/regex-bang-portable-dfa.cjs` checks 64
two-state binary DFAs embedded in a complete scalar interval partition,
2,560 word outcomes, 6,528 insufficient execution-budget cases, 20 malformed
program mutations and four boundary checks (including caller mutation after
validation). This is host-only finite verification of a candidate logical
representation, not a production compiler or guest result.

## Candidate shared execution-budget refinement

For a sequentially visited composite, let B be the initial logical execution
budget and R the remaining budget. Each reached leaf consumes its actual
charged steps c, with 0 <= c <= R. Set R' = R-c; if further work is required
when R' = 0, return BUDGET rather than Boolean mismatch. No child receives
a fresh copy of B. By induction on visited leaves, R = B minus the sum of
charged steps, and 0 <= R <= B. A nested composite preserves the same
invariant if it receives and returns the same ledger rather than resetting
it. This argument is independent of the number of nested nodes.

Only Boolean outcomes may be negated or used for Boolean short-circuiting.
A reached failure propagates unchanged; unvisited arms incur no leaf work.
The candidate host model treats leaf costs as precomputed scalar charges
and simulates consuming the remaining budget when a leaf needs more work.
It distinguishes DOMAIN from INVALID_INPUT; actual heterogeneous dispatch
must resolve domain admission under existing Pattern rules before evaluation.
It does not specify the public composition API, parallel scheduling,
decoding/lookup charges, zero-cost node overhead, or error precedence within
a leaf. Production must bound those costs independently.

`verification/regex-bang-composite-budget.cjs` enumerates all sequences of
up to three abstract leaves, costs 0..2, four leaf outcomes, seven budgets
and applicable sequential ALL/ANY/NOT/FIRST operations. It compares a
remaining-budget interpreter with an independent prefix-sum oracle:
39,669 checks, including 7,392 budget failures and 21,150 reached non-Boolean
failures. These are bounded host-model checks, not production refinement or
proof of nested/parallel implementations.

## Ordered epsilon closure without host recursion

For a prioritized NFA, visit a state at most once per input position, marking
it before following outgoing epsilon edges. The explicit DFS worklist models
the pending recursive calls: a split pushes the lower-priority successor
first, then the higher-priority successor, so LIFO order is identical to
recursive left-first evaluation. A save operation copies its capture state
before updating a slot; siblings retain the prior state. Induction on the
pending-call stack establishes identical terminal order, first-visit
deduplication and capture-state choice for this closure operation. For N
instructions with at most two successors, at most 1+2N work items are popped
per closure invocation, and at most N+1 are pending simultaneously. These
bounds exclude capture-copy costs and do not constitute total match budgets.

The companion `verification/regex-bang-ordered-closure.cjs` enumerates 4096
three-state instruction graphs, three entry states and eight initial visited
masks (98,304 comparisons). It checks ordered terminals, abstract capture
traces, first-visit order and stack/pop bounds against a recursive oracle.
The model abstracts anchors and actual capture-slot values; it is not a
proof of source parser, complete Pike VM, or cross-backend guest refinement.

JavaScript host offset convention: a valid UTF-16 code-unit offset cannot
split a surrogate pair. After an empty match, advance one whole scalar, or
stop if at end-of-input. The host convention does not freeze the public Atto
capture-index ABI or canonical String validation.

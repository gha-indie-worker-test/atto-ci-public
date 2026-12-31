# Scalar switch colon dispatch — verification supplement (2026-11-28)

Owner direction: switch should support concise grouped case labels and predicate cases and be easier to parse/optimize than general match. This is a proposed additive fast profile, not removal of the existing typed pattern-switch syntax in typed-match-switch-arms-v1.md or pipeline-control-subject-patterns-v1.md.

## Statement syntax (aligned with candidate #352)

The surface grammar is specified by the companion candidate #352; this supplement supplies independent dispatch refinement, SMT arithmetic and AOT evidence gates, not a second normative grammar. The procedural colon form uses `do switch subject over ... end` or `switch subject over { ... }`; bare unbraced colon arms without `do` are not admitted.
```atto
fnc classify(int v): bool {
    do switch v over
        case 7, 8:
            return true;
        case v < 5:
            return false;
        default:
            return true;
    end;
}
```
The grouped labels are equality alternatives, not a tuple or a sequence. A standalone relational case is a checked bool predicate over in-scope variables. In the initial scalar profile admit only statically typed, side-effect-free integer comparisons against the bound subject; reject ambiguous boolean value-label versus predicate use until a general grammar is settled. Preserve existing bool-subject literal matching, existing case Pattern -> arm, optional type annotation : T ->, legacy forms and switch default aliases. A colon followed by a statement suite is not an arm-result annotation. Parse alternatives using expression grammar and top-level delimiters, never a textual scan for comma/colon. Nested calls, tuples, literals, ternaries, comments, and nested switches must not terminate the outer case. Reject malformed or mixed separators and ambiguous productions with positioned diagnostics, not guessed rewrites.

Every case has its own lexical block. No implicit C-style fallthrough; reaching the end of a statement case exits switch, and return exits the nearest lexical callable. Default is at most one and last in this new profile. Require exhaustive or definite-return coverage when used in a value/return context. Reject statically duplicate unconditional labels and unreachable arms under existing rules; model below also checks ordered dispatch over overlapping plans, which is not a claim that every modeled plan is source-legal.

## Pipe and callable boundary
Owner's exact example:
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
Retain as a target pending owner decision on deferred/partial application. Existing eager value pipe invokes the unary lambda once with 5 and produces bool, not a callable; unary f cannot be called with zero args. The nested switch is not the immediate pipeline stage and cannot acquire an implicit subject from a distant pipe. Do not silently bind a missing subject or change callable arity or type. Canonical current semantic alternatives: use `do switch v over ... end` inside the lambda with a statement body, bind a unary callable and call `f(5)`, or use the immediate stage `5 |> switch |int v| over case 7 -> true, case 8 -> true, default -> v >= 5 end` (value arms). In the latter form a block return exits the enclosing callable; it is NOT a local value yield. A deferred zero-argument closure, if approved, must capture the input according to the ordinary ownership/effect rules and have zero-argument type; construction versus invocation effects must be explicit. Do not silently relax the accepted function-type signature delimiters.

## Typed dispatch and optimization
Use a restricted scalar switch AST and checked dispatch plan; do not implement by string rewrites or runtime eval. Evaluate the subject once, even on default-only dispatch. A contiguous block of fixed, side-effect-free, same-domain scalar labels can be lowered to a comparison chain, balanced search, jump table, Wasm br_table or JS switch as appropriate, but never move tests across a predicate/guard/effect barrier. A table must check signed bounds and use checked index arithmetic before indexing; a sparse range must not allocate a dense table. Duplicate/overlap and nominal equality checks precede optimization. No table for unproved equality, unknown dynamic values, or effectful comparisons. Preserve selected arm identity, not just the final scalar (the example has multiple true cases), ordered predicate trace, default, scope and cleanup. Rich structural/ADT/destructuring and reusable Pattern descriptors remain match capabilities; existing typed switch compatibility is not removed. A simpler grammar and potentially faster scalar dispatch do not imply measured parsing or runtime speedup. Benchmark parser and guest separately with dense/sparse labels, negative and extreme values, cold/warm execution, and report code size.

## Verification gates
Independent positive compiled guest cases: 7 and 8 share arm, 4 false, 5 true default, signed minimum/maximum, default-only once, distinct branch IDs, predicate before/after fixed group, nested switch and statement suite completion without fallthrough, callable return boundary, eager pipeline scalar result, explicit bound unary f(5). Negative: original inconsistent unary f(), missing standalone subject, duplicate group label, duplicate default, invalid type, malformed colon and missing suite, wrong annotation type, ambiguous bool case, nonexhaustive value switch, wrong return destination. Preserve existing arrow/annotation regressions and formatter round-trip. Deferred source remains proposed, not a positive certification. Every backend receipt must name exact source/head/tree, toolchain, output, trace or diagnostic/no artifact. No backend execution claimed by this specification.

The companion finite model compares a sequential dispatch oracle and contiguous literal-table lowering on ten signed scalar subjects, lists of length 0..4 over six kinds, and four fault controls. It is restricted host evidence, not a proof of parser behavior, compiler refinement, ownership, actual jump-table code generation or performance.

## General-length refinement argument (conditional)

Let s be the checked subject snapshot. Partition the ordered arms into maximal contiguous pure literal-label blocks and singleton predicate barriers. For each literal block B, define T_B(k) as the least source index in B whose label equals k, undefined if no such index exists. Assume total pure equality identical to checked label equality, exact lookup including bounds, and unchanged predicate/environment semantics.

Lemma 1: sequentially visiting B either returns T_B(s) with no predicate observations or reaches its end with no observations. Exact table lookup gives the same result.

Lemma 2: a singleton predicate barrier is evaluated once on the same snapshot/environment; on true it selects the identical arm; on false it yields the identical observable continuation. If it diverges or throws, neither implementation reaches a later block.

Theorem: induct over the number of blocks. Empty suffix selects the same default or no-match. For a nonempty suffix, Lemma 1 or 2 gives identical selection or identical continuation state and trace. On continuation apply the induction hypothesis. Subject evaluation precedes both dispatch paths exactly once. The original checked lexical arm body and cleanup remain unchanged. This proves abstract dispatch equivalence under the stated assumptions, not purity, bounds, source legality or production compiler refinement. The finite model checks a restricted instantiation; the separate arithmetic model below was executed by Z3.

## Zero-GC and full-AOT implementation gate

A fixed scalar dispatch plan is compiler-owned immutable metadata or direct control flow, not a heap object created on dispatch. Statically selected labels, arm IDs and table holes must be materialized before guest execution. The dispatch path introduces no allocation, managed boxing, reflective lookup, JIT or runtime code generation. User arm bodies and subject evaluation retain their own effects and allocation policy; this is not a blanket claim that the entire program allocates nothing. Runtime Pattern arrays use statically laid out descriptors where possible; when storage is needed, use the current contextual arena with explicit ownership and bounded admission, not implicit managed-heap fallback. Closures with captures require a separately checked lifetime/layout and are not implicitly boxed.

For a candidate signed-i64 table using u32 entries, require signed lo <= hi and unsigned span = (u64)hi - (u64)lo < 4096. The count is span+1; check subject range before narrowing the unsigned offset (u64)x - (u64)lo to u32. All offsets are below count, and the complete four-byte entry is within the maximum 16 KiB table. The bound is a candidate implementation policy, not a mandated ABI or optimal strategy; sparse tables still need density/cost checks. A hole is a checked miss to the next predicate barrier/default, never an arbitrary arm target. Require verified backing extent/alignment, arm IDs, lifetime and provenance independently of arithmetic. Do not emit signed-overflowing subtraction in native C/C++ or LLVM no-wrap flags without proof.

The exact SMT-LIB blob 3dd4c80ecc1471e4fb9d297117d0dd8aad7921a2 (tests/scalar-switch-table-bounds.smt2) was executed locally via libz3: six UNSAT safety queries and three SAT fault controls. These prove the stated bit-vector arithmetic obligations for all modeled 64-bit inputs under admission, not production memory safety, guest codegen, allocator counts, or performance. Full AOT evidence requires an emitted target artifact, independent execution with JIT/runtime compilation disabled, and allocation instrumentation for the dispatch path. Distinguish Atto-owned zero-GC from any host runtime collector.

## Two-word scalar membership refinement (optional implementation profile)

The merged single-word proof in #375 addresses a bounded group of literal alternatives. This supplement proves a two-word representation for arbitrary bit contents in a span of at most 128 consecutive signed-i64 values, without introducing a public representation or requiring a dense jump table. Compute span and delta by unsigned/modular subtraction of signed bit patterns, after statically checking signed lo <= hi and unsigned span < 128. Select the low or high constant word using unsigned delta < 64; mask the shift count with 63 before the shift, even when the subject is outside the range; combine the selected bit with unsigned delta <= span. This avoids an out-of-width native shift even if a compiler evaluates the bit expression eagerly. Do not attach signed or unsigned no-wrap flags to the modular subtractions. Mask bits must reflect checked literal membership and equality, and this optimization must not cross arm/predicate barriers or reorder observable evaluations.

The exact model tests/scalar-switch-two-word-membership.smt2 (Git blob 80fd1b4afc288c735cad5ef3d2807aee473aea51) executed with libz3: four UNSAT safety obligations (signed range equivalence, shift bounds, arbitrary two-word mask extraction, end-to-end membership equivalence) and three SAT weakened-rule witnesses (missing range gate, wrong selected word, unmasked shift). These prove the abstract integer/bitvector operation under the admitted span and exact mask assumptions. They do not prove production compiler lowering, LLVM poison handling outside this operation, mask construction from parsed labels, guest execution, or performance. Neither runtime storage allocation nor runtime code generation is required by this candidate. Keep existing #352 syntax and #375 single-word model; this optional proof is not a competing language rule.

### Mask construction induction

The extraction theorem assumes correct constant mask contents. The companion tests/scalar-switch-mask-construction.smt2 (exact locally executed blob badfc7ba5eb2a31e76ab829e6d32558617764e96) proves the empty base and arbitrary-word insertion step: a checked offset in [0,127] adds exactly its singleton to the represented set, preserves other bits, and a rejected offset leaves both words unchanged. Re-insertion is idempotent at the representation level, not permission to admit duplicate source labels. Compose this induction with the signed-range and extraction lemmas for an arbitrary finite list of prechecked in-span offsets. Local libz3 returned four UNSAT and two SAT controls (wrong word and replacement rather than union). The source checker must still reject duplicates and resolve equality/nominal types; mapping actual parser labels into checked offsets, constant emission and backend optimization are not proved here.

### Native reference refinement

The companion tests/scalar-switch-native-mask.c (exact locally compiled blob 9610d845ed162661cc45208ed70c6c8b4bb98b3b) implements checked mask construction into a fixed-size value and unsigned two-word lookup. GCC and Clang at O1/O2, with ASan/UBSan and warnings as errors, each executed 8,200 generated groups and 573,602 membership comparisons to independent linear equality, including signed extrema, empty groups, word boundaries and repeated input labels. The range-gate and word-selection mutants differ on 3,208 and 16,917 queries respectively; five invalid construction inputs leave the prior output value unchanged. These are bounded, native C reference results, not actual Atto frontend or emitted guest evidence; no performance, allocator instrumentation or whole-process allocation claim. Duplicate insertions are tested for idempotent mask construction, not admission of duplicate source case labels. The source-owned CI job checks all four exact receipts in addition to the SMT proofs.

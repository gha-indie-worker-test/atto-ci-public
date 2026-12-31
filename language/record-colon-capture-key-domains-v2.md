# Record colon shorthand and key domains — v2 candidate (2026-11-28)
Status: TARGET_NOT_EXECUTED. Latest owner question proposes dotted/braced Record, explicit colon/comma normalized Record, and context-independent capture notation. This is a candidate migration of conflicting recursive-product-literals-v1 and pair-literals-and-bindings-v3 rules; do not silently change old version semantics.

- At a Record item boundary :IDENT is a static field pun (name: ordinary scoped read of name), not a flattening operation, map key or pattern. Bare :v at expression RHS is invalid. In binding/match patterns, separate pattern grammar treats a field pun as a field selection/binding, not an expression; actual binding syntax/ownership follows existing pattern contracts.
- Proposed (:v) is a grouped read of v, not a Record; it has ordinary expression type, effects and ownership. (:,v) constructs a normalized Record with v:v; (:,v,r) has two fields; (:) is empty normalized Record. Normalized items accept bare identifier puns, :IDENT puns, explicit identifier fields, or statically proved normalized-compatible Record spreads. Parentheses must never rely on expected type or overload to select this new syntax. Legacy direct initializer (:v) Record meaning needs explicit version migration; never reinterpret historical source silently.
- .{} is explicit empty exact-label Record. A typed Record initializer {} is equivalent. Untyped bare {} remains ambiguous with Map and rejects, while typed Map<K,V> {} remains Map. Ordinary nonempty {v:v}, {:v}, .{v:v}, .{:v} are equivalent when same key domain/shape. Preserve block contexts.
- Proposed exact-label Record (dotted) can hold statically decoded arbitrary nonempty well-formed string labels (no control characters), e.g. .{"x-request-id":42}. Plain braces retain existing versioned quoted-label grammar; in this candidate only dotted braces admit raw nonidentifier labels. Exact labels compare decoded code points without trimming, case-folding or Unicode normalization. Normalized Record means ordinary compiler-validated identifier names only, NOT silently rewriting raw text. Actual ordinary identifier rules govern; bounded model is ASCII subset. Both are statically known heterogeneous shapes, not dynamic maps. The key-domain distinction must survive formatting, serialization, equality and checked conversion; if all keys are identifier-compatible, decide whether types are equivalent via explicit canonical shape policy before ABI work.
- Maps use evaluated key => value, homogeneous checked K/V, existing stable Hash/Eq. No pun => implicit Map. Record/Map mixture and dynamic map spread into Record reject. Explicit checked conversion may prove a fixed complete shape, exact valid labels, no collision, compatible values and ownership; no automatic key normalization or arbitrary dynamic shape synthesis. Exact Record -> normalized Record must validate all labels and collisions; no lossy conversion. Identifier field access requires exact valid identifier; nonidentifier static label lookup via literal indexing only after checked lowering. Named argument spreading requires all keys resolve to unique formal slots; arbitrary raw labels cannot become argument names.
- Capture reads exactly once, left-to-right, no implicit copy/move/freeze, no widening mutable or actor authority. Resolve duplicate labels and invalid/moved/unreadable bindings before publication; ordinary failure/drop/borrow semantics remain. Nested Records not flattened. f(v, {:v}, {:r,:v}) passes three positional arguments, not named argument expansion.
- Model distinguishes an already-lexed delimiter/item abstraction (not lexer), finite bounded combinations length 0–3, exact-label controls, source-order and basic preflight. Does not prove actual parser, arbitrary Unicode identifier policy, spread lowering, compiler ownership, formatter, native ABI, or guest execution. Result: {"classificationCases":9840,"explicitExamples":19,"valueControls":4,"rejectionControls":9}.

Examples:
~~~atto
const v = .{x:5};
const Record a = {};
const Record b = .{};
const Record r = {:v};
const Record nested = {v: {:v}};
const Record grouped = {v: (:v)};
const Record normalized = (:,v);
log.info(v, {:v}, {:r,:v});
~~~

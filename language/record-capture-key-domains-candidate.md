# Record capture and key-domain separation — design candidate

Status: historical proposal following #329, retained for provenance only. Superseded where inconsistent by [Unit, contextual tuple and record literals — v3](unit-tuple-record-v3.md), including approved normalized constructors and current legacy capture rules. Statements below describe the original restricted model, not current normative grammar. Model-only evidence; all compiler and formatter refinement of this fragment is NOT_EXECUTED.

## Ordinary expression capture
`{:v}`, `.{:v}` and `{|:v|}` construct a Record with static label v and the entire value read from the accessible binding v. At a Record item boundary `:IDENT` lowers to Field(IDENT, Read(IDENT)); no standalone colon-prefix operator is introduced. `{v: v}` is equivalent, with one read and no implicit flatten/copy/move. Mixed explicit fields/captures check duplicate labels before evaluation. Unresolved bindings and mixed Map/Record entries reject. Destructuring is a separate pattern grammar: a capture selects the matching field and introduces a checked binding, with normal alias/loan rules, not a read of a pre-existing local. Do not infer new pattern support from this expression model.

```atto
const v = .{x: 5};
const Record r = {v: v};
const Record same = {v: {x: 5}};
log.info(v, {:v}, {:r, :v});
```

The logging call passes exactly three positional arguments, not named args or spread. Logger overload support is independent. A typed Record context admits both `{}` and `.{}`; anonymous empty `{}` retains the #329 Map default. Nonempty capture braces select Record. Arrow key expressions select Map and cannot be mixed with capture fields. `{v: :v}` has no value expression at its RHS and rejects. `{v: {:v}}` is a nested Record. Ordinary expression `(:v)` and `{v: (:v)}` remain unresolved/rejected in this candidate, not a new Pair operator. The historical declaration-local parenthesized capture rule is not silently removed.

## Proposed key-domain distinction — owner decision required

Consider exact-string static labels for brace/dot Record forms, versus an identifier-only static-field subset for a new explicit normalized Record constructor. Do not silently enable arbitrary quoted labels in existing compiler editions or change the #329 dot alias. The proposed spelling `(:)` would explicitly select an empty identifier-key Record, and `(:,v)` would be a one-field Record capturing v, with the leading colon/comma a distinct marker; named fields could use existing field separators. This spelling is not enabled by the reference checker. `(:v)` lacks that marker and must not become a Record automatically at an ordinary expression site. Whether to preserve the older declaration-local form and whether key-domain is a separate type or checked refinement remain open.

Use "normalized" to mean a statically validated identifier domain and canonical shape, not automatic case-folding, Unicode normalization, whitespace trimming, or punctuation replacement. Both candidate domains keep field order independent of type identity while evaluating values in written order. Arbitrary static string labels (if adopted) require exact decoded identity and bracket access when not identifiers. Dynamic keys belong to Map, not open-ended static shape inference. A Map-to-Record conversion needs a proven closed key inventory, duplicate/collision checks and compatible value/ownership proofs; a runtime conversion must be explicit and checked against a declared shape. Reject rather than silently rename keys. No implicit map spread into a Record, no data loss. Key normalization itself, if desired, must be an explicit operation with collision handling.

## Verification boundary

The appended bounded reference checker in conformance/nested-record-fragment-model.mjs models identifier captures in three brace forms, nested values, empty contextual Record, arrow-Map separation, and read order for the three logging arguments. It compares capture ASTs with expanded field ASTs, checks rejection of invalid ordinary expression forms, and exercises a restricted lowercase ASCII candidate identifier-domain predicate. It does not parse full calls, validate production Unicode identifiers, prove destructuring ownership, execute a guest, or implement the proposed colon/comma syntax. The key-domain check is a small predicate consistency check, not a proof of general Map conversion. In-session reference execution: 36 capture equivalences, 108 nested equivalences, 16 denials, 100 candidate key pairs, three logging argument values. Production verification requires token-aware parser/formatter round-trips, typed AST, exact evaluation traces, scoped capture/move/borrow tests, duplicate decoded names, and actual compiled guests on all applicable backends.

# Record capture and delimiter boundaries — candidate follow-up

Owner examples 2026-11-28. Keep identifier Record, decoded-string DynRecord, and typed Map separate. In expression field-entry position, :name desugars to name: name; in a pattern, it is a binder (separate binding semantics). No flattening, implicit spread, ownership transfer, coercion, or named-call rewrite. Explicit .{...}, {|...|}, and identifier-key {...} have the same Record kind where the existing literal grammar admits them. Typed empty .{} and {} agree. Map entries use =>; empty braces use context.

Examples:
```atto
const v = .{x: 5};
const Record r = {:v};
const Record s = {v: v};
const Record t = {v: {x: 5}};
const Record u = {v: {:v}};
log.info(v, {:v}, {:r, :v});
```

Reject bare :v in scalar expression position, {v: :v}, duplicate explicit/captured fields, unbound captures, and any unsupported mixed map/record entry. Resolve lexical binding once; preserve nested shape, type, evaluation order, lifetime and ownership. In existing implementation branches (:v) denotes a one-field parenthesized aggregate, not scalar grouping. Keep this behavior as a compatibility candidate pending an explicit decision about the proposed (:,v) marker; do not silently reinterpret either form. Quoted parenthesized DynRecord retains exact decoded labels. No case folding or NFC normalization until the owner defines normalization, collision and conversion policy. Map to Record spread requires explicit checked conversion with identifier-domain validation, known shape, duplicate/ownership policy, and no silent data loss.

Evidence: JS #324 bounded constexpr implementation, adapted V8 compiler/guest tests; general runtime capture, calls, pattern matching, logging, map spread, all other backend execution remain unverified. The companion reference checks only abstract value/label semantics.

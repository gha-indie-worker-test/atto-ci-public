# Virtual construction v1

Each row in `manifest.tsv` gives an independent UTF-8 Atto source and either the exact signed integer result of main or `reject`. A rejection requires a language diagnostic before code generation. A crash, timeout, missing compiler, partial output or runtime trap fails the case. Six programs must return 42 and fourteen must reject.

The prefix controls differ from their qualified counterparts by a single construction expression. Compare checked lowering or executable output and execute both. The independent-value case constructs a second value before reading the first. The incomplete case removes a required initializer from the zero-argument constructor.

From this directory run `rustc --edition 2021 --test corpus.rs -o /tmp/virtual-tests && /tmp/virtual-tests` to check corpus integrity. Compiler execution is a separate gate. The common subset covers fieldless classes and scalar attached structs. It does not certify allocator selection, actor startup, native class ABI or failure cleanup.

See atto-lang/atto-spec#948.

## Positional struct construction

Run [the six additional cases](positional/manifest.tsv) relative to their own directory. The original 20-case manifest and its Rust integrity test remain scoped to the top level. Apply the same diagnostic and execution criteria to both suites.

| Expression | Expected behavior |
| --- | --- |
| `Abcd::make(42, false)` | The constructor adds one. Main returns 43. |
| `Abcd::make{42, false}` | Direct initialization in field declaration order. Main returns 42. |

The positive sources differ only in delimiters. Reject missing, extra and mistyped fields. The missing-field case has a matching one-argument constructor. The invalid parenthesized call matches the fields but has no matching constructor. Neither may fall back to the other operation.

This suite uses grouped `with` declarations. The positional manifest does not measure out-of-line declaration support.

## Empty shapes

Run [empty-shapes-v1.json](empty-shapes-v1.json) as a separate suite. Eight programs return 42 and nine require compile-time rejection. Each case supplies a complete source and an expected result or diagnostic category. Require rejection before code generation.

`A::make{}` builds a fieldless A without selecting a constructor. `A::make()` invokes an applicable constructor. The paired cases check required and ambiguous constructors, a nonempty shape with a zero-argument constructor, and nominal values that occupy no scalar slots. An enclosing shape must still receive the correct fieldless value in its declared position.

## Declaration equivalence

Run [owner-attachments-v1.json](owner-attachments-v1.json) independently. Nine programs return 42 and six require compile-time rejection. Check both constructor headers, an out-of-line method, declarations before the owner, mixed inline and external overloads, and both construction delimiters. Reject unknown owners, incomplete initialization and duplicate signatures even across different declaration forms.

Use this additional program as a separate execution check. Expect 42.

```atto
define struct Abcd as
    int foo;
    bool bar;
end
define constructor on Abcd(int x) {
    self.foo = x + 1;
    self.bar = true;
}
define mtd on Abcd read(): int { return self.foo; }
pub fnc main(): int {
    const Abcd a = Abcd::make(40);
    const Abcd b = Abcd::make{1, false};
    return a.read() + b.foo;
}
```

Repeat with each header below replacing the constructor header. Also move the constructor before its owner, change the struct delimiters to braces and compare with attached lowering.

- `define constructor on Abcd with (int x)`
- `define pub constructor on Abcd(int x)`
- `define pub constructor on Abcd with (int x)`
- `constructor (Abcd)(int x): self`

Reject an unknown owner, a missing required field assignment or two declarations of the same signature across spellings. Check an ordinary field named `on` as a contextual keyword control. Same-module tests cannot establish external visibility.

## Opt-in overload checks

For both methods and constructors, run each family in both declaration orders. Repeat with one member moved out of line.

| Parameter lists | Supplied arguments | Required outcome |
| --- | --- | --- |
| `(int x)`, `(bool x)` | `(false)` | Boolean overload |
| `(int x)`, `(int x, bool b? ??= false)` | `(1)` | Fully supplied overload |
| `(int x, int y? ??= 2)` | `(1)` | Bind y to 2 |
| Same | `(1, 0)` | Preserve explicit zero |
| `(int x, int y? ??= 2)`, `(int x, bool b? ??= false)` | `(1)` | Ambiguous call |
| `(int x)`, `(int y? ??= 1)` | Any | Duplicate declaration |

Use distinct observable returns or field writes. Run the separate [overload manifest](overloads/manifest.tsv) with scalar omission defaults and constructor delegation enabled. Eight programs return the listed integer. Five require a compile-time diagnostic for ambiguity, duplicate signature or a delegation cycle. Unsupported syntax alone cannot satisfy a negative case.

## Scalar Option overloads

[The Option contract](option-overloads-v1.json) exercises 17 successful programs and seven compile-time diagnostic cases. Run `node scripts/named-overloads-v1.mjs ../atto-platform-conformance/fixtures/virtual-construction-v1/option-overloads-v1.json` in the JS checkout. The existing [named contract](named-overloads-v1.json) runs through the same checker with its own digest.

The opt-in profile distinguishes required `int? x` from omittable `int? x?`. An explicit `None` selects only the None fallback. An absent slot, `omit` or `_` selects only the omission fallback. Forwarding a resolved parameter supplies its value. An untyped None that still matches multiple Option payload types is ambiguous. Scalar arguments never lift to Some during selection. These cases cover int and bool payloads with literal defaults. Nested Option payloads and computed defaults remain outside this suite.

## Bounded scalar generics

The [generic cases](generic-overloads-v1.json) exercise seven guest results and six compile-time rejections. Run `node scripts/named-overloads-v1.mjs ../atto-platform-conformance/fixtures/virtual-construction-v1/generic-overloads-v1.json` in the JS checkout with the matching runner. The profile enables `genericOverloads` and `omissionDefaults`.

An owner has one explicit int or bool parameter. Check both instantiations even if only one is used. Keep their nominal identities distinct. A method may infer scalar variables from supplied arguments. Repeated occurrences must agree. Reject two equal-length signatures if any independent substitution makes every slot equal. A return annotation cannot distinguish signatures. The compiler emits direct calls. This experimental profile excludes generic bounds, nested generic arguments and generic defaults.

Run `z3 generic-overload.smt2` in this directory. Expect unsat, sat, unsat, unsat, sat, unsat. The [model](generic-overload.smt2) compares equality closure with exhaustive substitution for two local variables per declaration and two scalar types, and checks post-filter precedence for three candidates. It does not certify an implementation. The JS differential test checks 5,888 source cases separately.

## Initialized class field reads

The 16 programs in [initialized-reads-v1.json](initialized-reads-v1.json) cover classes whose fields are deferred final integers. A read requires a prior assignment on every path to the read. A branch guard cannot rely on assignments in preceding sibling arms. An assignment cannot initialize its own right-hand side. Passing the partially constructed receiver to another function must fail.

Run the paired check from the atto-source.llvm checkout with Node and Clang available.

```sh
node frontend/tests/initialized_reads.mjs "$FIXTURES/initialized-reads-v1.json" frontend/target/debug/attoc target/debug/atto-llvm
```

Six programs must return their declared values on Wasm and at both native optimization levels. Ten must fail compilation with a field initialization, native admission or borrow diagnostic and leave no output artifact. This suite covers integer fields only. It does not exercise resource destructors.

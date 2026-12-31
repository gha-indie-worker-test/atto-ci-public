// Checks grammar/grammar.ebnf against examples taken from the spec text.
// Every row names the document that decides it. These rows test the grammar
// only; they are not compiler evidence for any backend.
import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {Grammar} from "../tools/grammar-recognizer.mjs";

const grammar = Grammar.load();
const accept = (production, ...sources) => {
  for (const s of sources) assert.ok(grammar.accepts(production, s), `${production} must accept: ${s}`);
};
const reject = (production, ...sources) => {
  for (const s of sources) assert.ok(!grammar.accepts(production, s), `${production} must reject: ${s}`);
};

test("bitwise operators, shifts and comparisons nest in the normative order", () => {
  // language/bitwise-and-stream-operators-v1.md, spec/16. A production that
  // derives the operator as its own top level fixes where it binds.
  accept("shift", "1 + 2 <<< 3", "8 >>> 1 + 1", "-8 ashr 1"); // BW-009: (1 + 2) <<< 3
  reject("additive", "2 <<< 3", "1 + 2 <<< 3");
  accept("comparison", "a <<< 1 < b");
  accept("bit_and", "a & b eq c"); // a & (b eq c)
  reject("equality", "a & b eq c");
  accept("bit_xor", "a ^^ b & c");
  reject("bit_and", "a ^^ b");
  accept("bit_or", "a | b ^^ c");
  reject("bit_xor", "a | b");
  accept("logical_and", "a | b && c");
  reject("additive", "a & b", "a | b");
  accept("set_expr", "set x ashr= 1", "set x ^^= 3");
});

test("^^ is integer XOR and there is no infix Boolean xor", () => {
  accept("bit_xor", "12 ^^ 10");
  accept("expression", "Xor(a, b)", "a || b && c", "a or b and c");
  reject("expression", "a xor b", "12 ^ 10");
});

test("ranges bind below logical_or and do not chain", () => {
  // spec/23-range-iteration-and-value-blocks.md
  accept("range_expr", "a + 1..n", "1..=80", "a or b..c");
  reject("logical_or", "1..5");
  reject("expression", "1..3..5");
  accept("for_stmt", "for id in 1..1024 { visit(id); }");
});

test("conditional statements and values", () => {
  // spec/27-value-conditionals-and-do-if.md, spec/ifnot-unless.md
  accept("statement",
    "if ready { act(); } else { retry(); }",
    "if complete { break; }",
    "ifnot ready { retry(); }",
    "do nb { work(); }", // decisions/2026-12-22-suspension.md
    "unless should_stop { process_next(); }",
    "if true do break; fi",
    "ifnot true do break; fi",
    "unless false do break; fi",
    "do if ready then process(); else retry(); fi",
    "do ifnot ready then start_worker(); else notify_ready(); fi",
    "if first do process(); elif second do retry(); else do report(); fi");
  reject("statement",
    "if ready { act(); } fi",
    "if ready { act(); } else { retry(); } fi",
    "if ready do act();",
    "if ready { act(); } else retry(); fi");
  accept("expression",
    "if ready then 200 else 500 fi",
    "unless ready then 5 else 6 fi",
    "if x > 10 then const int twice = x * 2; twice + 1; elif x > 0 then x else 0 fi");
  reject("expression", "if ready then 7 fi");
});

test("ternary", () => {
  // spec/27-conditional-expression-modes.md
  accept("expression",
    "ready ? 200 : 500",
    "ready ? { return 200; } : { ^ 500; }",
    "a ? 1 : b ? 2 : 3");
  accept("statement", "return ready ? 1 : 2;", "val int w = ready ? 200 : 500;");
  reject("expression", "ready ? 200", "ready ? 200 :");
});

test("default belongs to switch, not to match", () => {
  // spec/01-source-and-syntax.md, language/typed-match-switch-arms-v1.md
  accept("expression",
    "match<int> x over on 1 -> 10, on _ -> 20 end",
    "switch<int> r over case Err(e) : int -> -3, case Ok(v) : int -> v + 1, default : int -> 0, end",
    "switch<int> r over on 1 -> 1, default -> 0 end");
  reject("expression",
    "match<int> x over on 1 -> 10, default -> 20 end",
    "match<int> x over on 1 -> 10, on default -> 20 end",
    "match<int> x over case 1 -> 10 end");
});

test("statement match arms close with end or braces", () => {
  // language/match-arm-delimiters-v1.md
  accept("statement",
    "match value over on 1 -> process(p); end on _ -> fallback(); end end",
    "do match value over on 1 -> { process(p); } on _ -> fallback(); end end",
    "do match value over on 1 -> { } on _ -> end end");
  reject("statement", "match value over on 1 -> process_one(); on _ -> fallback(); end");
});

test("set <- is the only simple reassignment", () => {
  // spec/27-optional-and-named-arguments.md, language/math-mutation-named-shapes-v1.md
  accept("statement",
    "set x <- x + 1;", "set self.f <- v;", "set x += 2;", "set x++;", "set --x;",
    "let y = set x++;", "let mut y = set x <- 20;",
    "set! x = 8;", // OBSERVED older spelling
    "m.set(k, v);");
  accept("expression",
    "foo(set x <- 4, x)", "foo(b: set x <- 10, a: set x += 2)", "foo(a: set x++, b: x)", "foo(x = 4, y: 8)");
  reject("statement", "set x = 4;", "set self.f = v;", "foo(set x = 4, x);", "let y = set x = 4;");
});

test("callable intrinsics have no identity of their own", () => {
  // language/explicit-invocation-v1.md
  accept("expression",
    "sub::ref", "ops.reflect::ref", "obj.arity::ref", "clock::do!", "foo::curry!", "f::arity!",
    "sub::partial(19, $)", "first::compose(twice)::and_then(ops.reflect)", "Colors::red");
  accept("statement", "f::do a, b;", "foo::partial ::, 5;", "inc::compose twice;", "foo 4, 5, 8;");
  reject("expression",
    "f::arity::ref", "sub::signature::ref", "sub::partial::ref", "f::compose::curry!",
    "f::ref!", "f::ref()", "foo::arity", "foo::signature");
  reject("statement", "f::do a, b", "f::ref x;", "f::compose::call::do! g;");
});

test("failure clauses pair their delimiters and allow one result position", () => {
  // language/checked-throws-annotation-v1.md
  const body = "{ return parse_config(read_file(path)); }";
  accept("function_decl",
    `pub fnc load_config(string path) -> Config throws IOError, ParseError raises RecoveryError ${body}`,
    `pub fnc load_config(string path) throws IOError, ParseError raises RecoveryError -> Config ${body}`,
    `pub fnc load_config(string path): Config throws(IOError) panics() ${body}`,
    `@Throws(IOError, ParseError) @Raises(RecoveryError) pub fnc load_config(string path) -> Config ${body}`);
  reject("function_decl",
    `pub fnc load_config(string path) -> Config throws(IOError ${body}`,
    `pub fnc load_config(string path) -> Config raises IOError) ${body}`,
    `pub fnc load_config(string path) -> Config throws IOError -> Config ${body}`,
    `pub fnc load_config(string path) throws IOError -> Config raises RecoveryError ${body}`);
});

test("integer literals may use single digit separators", () => {
  // spec/16-lexical-and-grammar-reference.md
  assert.deepEqual(grammar.tokenize("1_000").tokens.map((t) => t.kind), ["int"]);
  accept("expression", "1_000 + 42");
  reject("expression", "0x2A", "1_", "1__0");
  const literal = JSON.stringify(grammar.productions.get("integer_literal"));
  assert.ok(literal.includes('"_"'), "the integer_literal production itself admits the separator");
});

test("ownership operators at call sites", () => {
  // language/implicit-argument-borrow-v1.md
  accept("expression", "inspect(borrow! foo)", "adjust(borrow! mut foo)", "consume(take! foo)", "f(copy!! x)");
  accept("function_decl", "fnc adjust(mut Foo f): void { return; }", "fnc inspect(borrow! Foo f): int { return 1; }",
    "fnc identity(take! Foo owned): Foo { return owned; }");
});

test("Some and None are expressions and patterns", () => {
  // spec/27-optional-and-named-arguments.md, language/typed-match-switch-arms-v1.md
  accept("expression", "Some(1)", "None", "Some(Some(x))", "describe(\"A\", None)",
    "describe(\"A\", Some(\"Ace\"), city: Some(\"Lima\"))",
    "match<int> x over on Some(n) : int -> n + 1, on None : int -> 0 end");
  accept("pattern", "Some(c)", "None", "Some()", "Some(_)", "Ok(Some(c))");
  accept("statement", "match x over on Some(c) -> { use_it(c); } on None -> { } end",
    "do match await body.read_chunk(8192) over on Some(chunk) -> { } on None -> { } end");
  reject("expression", "Some", "Some()", "Some(1, 2)");
  reject("pattern", "Some", "None()", "Some(a, b)");
});

test("imports follow static imports v2 and its amendments", () => {
  accept("import_decl",
    // language/static-imports-v2.md section 2
    "import namespace http as client from std.http;", "import std.http from std.http;",
    "import ns http from 'std.http';", "import namespace std.http;", "import fnc sleep, now from std.time;",
    "import const PI from core.math;", "import module http, http3 from std.http;",
    "import actor Worker from pkg '@acme.jobs.worker';", "import trait Readable from core.io;",
    "import * as legacy from \"std.http\";", "import http as api.v1 from './http.atto';",
    "import demo from +src/common;", "import demo from \"https://github.com/demo/demo\";",
    "import namespace c from pkg 'https://foo.com';", "import pkg '@atto-lang.network.http';",
    "import pkg '@org.project.package' as org.package;",
    // section 2.1
    "import class (C, D), fnc (f, g), module m, namespace (z) from pkg '@a.b.c';",
    "import ([class C, D], fnc [f, g], module m, namespace [z]) from pkg '@a.b.c';",
    "import [class C, fnc f, (module x, y, z)] from pkg '@a.b.c';",
    "import class C, D as Data from pkg '@a.b.c';",
    // section 2.2
    "import std.collections.HashMap;", "import std.collections as col;", "import fnc std.time.sleep;",
    "import std.{ collections.{HashMap, class HashSet as Set}, io.{trait Read}, };",
    "import std.collections.{self as col, HashMap};", "import parent.parent.config;", "import pkg.config;",
    // language/default-namespace-and-reexports-v1.md
    "import default as root, http as web from pkg '@acme.bar.baz';",
    // language/import-selectors-v1.md
    "import foo.* as f from pkg '@org.foo.bar';", "import (interfaces parser), (traits f, a) from pkg '@org.foo.bar';",
    // language/package-sources-and-authority-v1.md
    "import http from pkg:npm '@org.project.package';", "import x from path './libs/foo';",
    "import x from www 'https://example.com/x';");
  reject("import_decl",
    "import class C, fnc f, module x, y, z from pkg '@a.b.c';", "import {A, B} from std.http;",
    "import class (C, D,) from std.http;", "import class () from std.http;", "import fnc a, from std.time;",
    "import default from pkg '@acme.bar.baz';", "import class default as x from pkg '@acme.bar.baz';",
    "import * from pkg '@org.foo.bar';", "import foo.* from pkg '@org.foo.bar';",
    "import http from pkg org.foo.bar;", "import http from network.http;", "import std::http;",
    "import http from std.http");
  accept("source_file", "export pub[pkg] class Client as HttpClient from './client.atto';");
  reject("source_file", "export pub class Client from pkg '@a.b.c';", "export class Client from './c.atto';");
});

test("complete examples of the string, array and HTTP pool documents parse", () => {
  // These documents are listed as no_syntax in grammar/spec-no-syntax.json.
  const blocks = (path) => [...readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
    .matchAll(/^```atto\n([\s\S]*?)^```/gm)].map((m) => m[1]);
  for (const path of ["language/string-scalar-snapshot-v1.md", "language/hosted-http-byte-pool-v1.md"]) {
    assert.ok(blocks(path).length > 0, path);
    accept("source_file", ...blocks(path));
  }
  accept("statement", "array.set(index, value);"); // language/array-slot-replacement-v1.md
});

test("bindings accept colon types, tuple aliases and explicit calls", () => {
  // spec/27-implicit-const-and-const-mut.md, language/tuple-destructuring-v1.md,
  // language/explicit-invocation-v1.md
  accept("statement", "const y: int = 10;", "let z : int = 20;", "val p: Array<Array<int>> = make();",
    "int x = 5;", "let (a, val r, val mut j) as const foo = f();", "const add_five = add::partial $, 5;",
    "server.start::do!;", "return 1, 2, 42;", "const c = inc::compose twice;");
  reject("statement", "let (a, ) = f();", "const c = add::partial;", "return a,, b;", "return a,;");
});

test("captures after a type test name their binding kind", () => {
  // language/type-tests-casts-and-using-v1.md
  accept("statement", "if candidate is int as val n then return n + 1; else return 0; fi",
    "do if load_optional() as const item then use_it(item); fi");
  accept("match_arm", "on is int as val n when n > 40 -> n + 1", "on is ~Point as val p -> { }", "on is int -> 0");
  reject("statement", "do if x is T as n then use_it(n); fi");
  reject("match_arm", "on is int as n -> 0");
});

test("loop headers", () => {
  // spec/27-loops-and-iteration.md
  accept("statement", "do { work(); } while (should_repeat());", "loop do { work(); } while (again());",
    "for { work(); }", "for _ do work(); end", "for (,,) do work(); end",
    "for (let i = 0; i < 10; i++) do work(); end", "for (Particle p of particles) { consume(p); }",
    "for (val item: int of numbers()) { consume(item); }", "for let i = 0; i < 10; set i += 2 { }",
    "val total: int = loop (val i: int = 0, val sum: int = 0) { break sum; };");
  reject("statement", "do {} while(true)", "for () {}", "for (,) {}",
    "for (let i = 0, i < 10, i++) {}", "loop {} while true;");
});

test("nominal owners and out-of-line members", () => {
  // language/out-of-line-receivers-constructors-and-state-v1.md,
  // language/declared-actor-pipe-signatures-v1.md, language/return-first-and-begin-callables-v1.md
  accept("source_file",
    "declare class Counter; pub constructor (Counter)(int n): self { } pub mtd (Counter self) get(): int { return 1; }",
    "declare actor Foo receives Input sends Outbound emits Output;",
    "mtd (Foo self) receive(ActorMail<Input> m): void { }",
    "define struct P { int x; } with { mtd int • sum() { return self.x; } }",
    "int <- f(int x) begin return x * 2; end fnc int • g(int x) { return x; }",
    "fnc connect(): void { } server.start();");
  reject("source_file", "define actor Foo;", "declare class Counter { int x; }");
});

test("types close nested generics and name lifetimes, callables and entries", () => {
  // spec/27-inferred-lifetimes.md, language/unit-tuple-record-v3.md
  accept("type", "Result<Option<Array<int>>, Error>", "Borrow<T, lt=a>", "|int, bool|. => String",
    "(int). -> int", "(K => V)", "(|int, bool|)", "typeof tbr");
  accept("function_decl", "fnc first<T, lt! a>(x: Borrow<T, lt=a>) -> Borrow<T, lt=a> { return x; }");
  accept("expression", "a >>> 1", "Channel<Array<int>>.bounded(32)");
  reject("expression", "a > > > 1", "\"a\" => 1 => 2");
  reject("type", "Array<int", "Array<int>>", "|int|. int");
});

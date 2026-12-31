// Keeps grammar/grammar.ebnf from lagging the spec
// (decisions/2026-12-26-grammar-tip-sync.md).
import assert from "node:assert/strict";
import test from "node:test";
import {existsSync, readFileSync, readdirSync} from "node:fs";

const root = new URL("../", import.meta.url);
const UNREVIEWED_LIMIT = 331;
const grammar = readFileSync(new URL("grammar/grammar.ebnf", root), "utf8");
const productions = new Set(
  [...grammar.replace(/\(\*[\s\S]*?\*\)/g, "").matchAll(/^([a-z_][a-z0-9_]*)\s*=/gm)].map((m) => m[1]),
);
const coverage = JSON.parse(readFileSync(new URL("grammar/spec-coverage.json", root), "utf8"));

test("every mapped spec document exists", () => {
  for (const {doc} of coverage.documents) {
    assert.ok(existsSync(new URL(doc, root)), `spec-coverage.json names a missing document: ${doc}`);
  }
});

test("every mapped production exists in grammar.ebnf", () => {
  for (const {doc, productions: names} of coverage.documents) {
    assert.ok(names.length > 0, `${doc} maps to no productions`);
    for (const name of names) {
      assert.ok(productions.has(name), `${doc} maps to undefined production '${name}'`);
    }
  }
});

test("every document cited by a note in the grammar body is mapped", () => {
  // The file header lists general sources; everything after the first
  // production is a per-production citation and must be in the map.
  const body = grammar.slice(grammar.search(/^[a-z_][a-z0-9_]*\s*=/m)).replace(/-\n\s+/g, "-");
  const cited = new Set(
    [...body.matchAll(/\b((?:language|spec|decisions|architecture)\/[A-Za-z0-9_\-/.]+?\.md)/g)].map((m) => m[1]),
  );
  const mapped = new Set(coverage.documents.map((d) => d.doc));
  for (const doc of cited) {
    assert.ok(mapped.has(doc), `grammar cites ${doc} but grammar/spec-coverage.json does not map it`);
  }
});

test("every spec document is mapped or classified", () => {
  // Without this, a new document that adds syntax and is never cited by the
  // grammar would leave every other check green.
  const {no_syntax: noSyntax, unreviewed} = JSON.parse(readFileSync(new URL("grammar/spec-no-syntax.json", root), "utf8"));
  const mapped = coverage.documents.map((d) => d.doc);
  const listed = [...mapped, ...noSyntax, ...unreviewed];
  const twice = listed.filter((doc, i) => listed.indexOf(doc) !== i);
  assert.deepEqual(twice, [], "a document is listed twice; when you map one, remove it from grammar/spec-no-syntax.json");
  const actual = ["spec", "language", "decisions"].flatMap((dir) =>
    readdirSync(new URL(dir, root), {recursive: true}).filter((f) => f.endsWith(".md")).map((f) => `${dir}/${f}`));
  const known = new Set(listed);
  assert.deepEqual(actual.filter((doc) => !known.has(doc)), [],
    "new spec document: cite it from the productions in grammar/grammar.ebnf and regenerate the map, or add it to no_syntax in grammar/spec-no-syntax.json");
  const present = new Set(actual);
  assert.deepEqual([...noSyntax, ...unreviewed].filter((doc) => !present.has(doc)), [], "a classified document no longer exists");
  // The backlog of 2026-12-30 may only shrink. Lower this number with it.
  assert.ok(unreviewed.length <= UNREVIEWED_LIMIT, `unreviewed grew to ${unreviewed.length}; classify the new document instead`);
});

test("every production of 2026-12-30 main is still defined", () => {
  // Backend claims (conformance/backend-grammar-conformance.json) name most of
  // these; the snapshot also protects the ones no backend claims.
  const names = JSON.parse(readFileSync(new URL("grammar/production-names.json", root), "utf8")).names;
  assert.ok(names.length >= 97);
  for (const name of names) assert.ok(productions.has(name), `production '${name}' was removed or renamed`);
  const claims = JSON.parse(readFileSync(new URL("conformance/backend-grammar-conformance.json", root), "utf8"));
  for (const backend of claims.backends) {
    for (const p of backend.productions) assert.ok(productions.has(p), `${backend.repo}: ${p}`);
  }
});

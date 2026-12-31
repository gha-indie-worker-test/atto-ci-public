import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";

const root = new URL("..", import.meta.url).pathname;

function grammarProductions() {
  const raw = readFileSync(new URL("../grammar/grammar.ebnf", import.meta.url), "utf8")
    .replace(/\(\*[\s\S]*?\*\)/g, "");
  return new Set([...raw.matchAll(/^([a-z_][a-z0-9_]*)\s*=/gm)].map((m) => m[1]));
}

test("grammar/grammar.ebnf is well-formed", () => {
  const out = execFileSync("node", ["tools/check-grammar.mjs"], {cwd: root, encoding: "utf8"});
  assert.match(out, /ATTO_GRAMMAR_OK/);
});

test("every backend claim names a production that exists in the grammar", () => {
  const productions = grammarProductions();
  const doc = JSON.parse(readFileSync(new URL("../conformance/backend-grammar-conformance.json", import.meta.url), "utf8"));
  assert.equal(doc.backends.length, 11);
  for (const backend of doc.backends) {
    assert.equal(backend.status, "NOT_VERIFIED", `${backend.repo} must not overclaim`);
    for (const p of backend.productions) {
      assert.ok(productions.has(p), `${backend.repo} claims unknown production '${p}'`);
    }
  }
});

test("backend-grammar-conformance covers exactly the subset-table backends", () => {
  const table = readFileSync(new URL("../docs/backend-supported-subsets.md", import.meta.url), "utf8");
  const doc = JSON.parse(readFileSync(new URL("../conformance/backend-grammar-conformance.json", import.meta.url), "utf8"));
  for (const backend of doc.backends) {
    assert.equal(table.split(backend.repo).length - 1, 1, `${backend.repo} must appear exactly once in the subset table`);
  }
});

test("grammar-v1 obligation exists and is NOT_EXECUTED", () => {
  const doc = JSON.parse(readFileSync(new URL("../conformance/grammar-v1.json", import.meta.url), "utf8"));
  assert.equal(doc.contract, "grammar-v1");
  assert.equal(doc.status, "NOT_EXECUTED");
  assert.ok(doc.cases.some((c) => c.kind === "negative"));
});

test("parameters and named arguments accept both owner-approved spellings", () => {
  const raw = readFileSync(new URL("../grammar/grammar.ebnf", import.meta.url), "utf8")
    .replace(/\(\*[\s\S]*?\*\)/g, "").replace(/\s+/g, " ");
  assert.ok(raw.includes('type identifier | identifier ":" type'), "declare: Type name, name: Type");
  assert.ok(raw.includes('argument = [ identifier ( ":" | "=" ) ] expression ;'), "call: x: v, x = v");
});

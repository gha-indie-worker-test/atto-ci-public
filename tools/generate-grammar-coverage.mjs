#!/usr/bin/env node
// Regenerates grammar/spec-coverage.json from the citations in
// grammar/grammar.ebnf (decisions/2026-12-26-grammar-tip-sync.md).
// A note that follows productions maps its cited documents to them; a
// section note with no production before it maps to the productions that
// follow it. The file header (before the first production) lists general
// sources and is not mapped. Run from repo root:
//   node tools/generate-grammar-coverage.mjs
import {existsSync, readFileSync, writeFileSync} from "node:fs";

const text = readFileSync("grammar/grammar.ebnf", "utf8");
const firstProduction = text.search(/^[a-z_][a-z0-9_]*\s*=/m);
const docRe = /((?:language|spec|decisions|architecture)\/[A-Za-z0-9_\-/]+(?:\.[A-Za-z0-9_\-]+)*?\.md)/g;
const mapping = new Map();
const add = (doc, name) => {
  if (!mapping.has(doc)) mapping.set(doc, new Set());
  mapping.get(doc).add(name);
};
let recent = [];
let pending = [];
for (const m of text.matchAll(/\(\*([\s\S]*?)\*\)|^([a-z_][a-z0-9_]*)\s*=/gm)) {
  if (m[2]) {
    recent.push(m[2]);
    for (const doc of pending) add(doc, m[2]);
    continue;
  }
  if (m.index < firstProduction) continue;
  const docs = [...m[1].replace(/-\n\s+/g, "-").matchAll(docRe)].map((d) => d[1]);
  if (recent.length) {
    for (const doc of docs) for (const name of recent) add(doc, name);
    pending = [];
  } else {
    pending = docs;
  }
  recent = [];
}
const missing = [...mapping.keys()].filter((doc) => !existsSync(doc));
if (missing.length) {
  console.error(`grammar cites documents that do not exist: ${missing.join(", ")}`);
  process.exit(1);
}
const out = {
  schema_version: 1,
  note: "Maps each syntax-bearing spec document to the grammar/grammar.ebnf productions that carry its surface forms. Generated from the TARGET notes in the grammar (decisions/2026-12-26-grammar-tip-sync.md); tests/grammar-spec-coverage.test.mjs keeps it honest. A spec change that adds syntax must add or update an entry.",
  documents: [...mapping.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([doc, names]) => ({doc, productions: [...names].sort()})),
};
writeFileSync("grammar/spec-coverage.json", JSON.stringify(out, null, 2) + "\n");
console.log(`ATTO_GRAMMAR_COVERAGE_OK documents=${out.documents.length}`);

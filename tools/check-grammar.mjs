#!/usr/bin/env node
// Well-formedness check for grammar/grammar.ebnf (interim gate until
// parser generation lands; see decisions/2026-12-22-grammar-parser-
// generation-deferred.md). Dependency-free; run from repo root:
//   node tools/check-grammar.mjs
import {readFileSync} from "node:fs";

const path = new URL("../grammar/grammar.ebnf", import.meta.url).pathname;
const raw = readFileSync(path, "utf8");

// Strip (* ... *) comments (non-nested in this file) and // comments.
const stripped = raw.replace(/\(\*[\s\S]*?\*\)/g, "").replace(/\/\/[^\n]*/g, "");

// Productions: name = rhs ;  (rhs may span lines)
const productions = new Map();
const re = /^([a-z_][a-z0-9_]*)\s*=\s*([\s\S]*?);/gm;
let m;
while ((m = re.exec(stripped)) !== null) {
  const [, name, rhs] = m;
  if (productions.has(name)) {
    console.error(`duplicate production: ${name}`);
    process.exit(1);
  }
  productions.set(name, rhs);
}
if (productions.size === 0) {
  console.error("no productions found in grammar/grammar.ebnf");
  process.exit(1);
}
if (!productions.has("source_file")) {
  console.error("start symbol source_file is not defined");
  process.exit(1);
}

// Terminals: quoted strings, character ranges, and the literal keywords
// used in the grammar. Any other lowercase identifier in a RHS is a
// nonterminal reference and must be defined.
const defined = new Set(productions.keys());
const errors = [];
for (const [name, rhs] of productions) {
  const withoutStrings = rhs.replace(/\?[\s\S]*?\?/g, " ").replace(/"[^"]*"|'[^']*'/g, " ");
  for (const tok of withoutStrings.match(/[a-z_][a-z0-9_]*/g) ?? []) {
    if (!defined.has(tok)) errors.push(`${name}: undefined nonterminal '${tok}'`);
  }
  // Delimiter balance within this production.
  for (const [open, close] of [["(", ")"], ["{", "}"], ["[", "]"]]) {
    const o = (rhs.match(new RegExp(`\\${open}`, "g")) ?? []).length;
    const c = (rhs.match(new RegExp(`\\${close}`, "g")) ?? []).length;
    if (o !== c) errors.push(`${name}: unbalanced ${open}${close} (${o} vs ${c})`);
  }
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`ATTO_GRAMMAR_OK productions=${productions.size}`);

#!/usr/bin/env node
// Validate conformance obligation files against the format in
// conformance/OBLIGATION_FORMAT.md. Dependency-free; run from repo root:
//   node tools/validate-obligations.mjs
//
// Scope: conformance/ is a heterogeneous corpus (vectors, profiles,
// host models, ...). This validator only checks files that opt into the
// obligation format, identified by schema_version 1 + a `contract`
// matching <name>-v<N> + a `cases` array whose entries carry
// id/obligation/status. All other conformance files are skipped.
import {readdirSync, readFileSync, existsSync} from "node:fs";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = join(root, "conformance");
const errors = [];
const seenContracts = new Set();

const files = readdirSync(dir).filter((f) => /-v\d+\.json$/.test(f) && f !== "obligation.schema.json").sort();
let checked = 0;

const isObligationFormat = (doc) =>
  doc && typeof doc === "object" &&
  doc.schema_version === 1 &&
  typeof doc.contract === "string" &&
  /^[a-z0-9]+(-[a-z0-9]+)*-v[0-9]+$/.test(doc.contract) &&
  Array.isArray(doc.cases) &&
  doc.cases.length > 0 &&
  doc.cases.every((c) => c && typeof c === "object" && typeof c.id === "string" && typeof c.obligation === "string" && typeof c.status === "string");

for (const file of files) {
  const path = join(dir, file);
  let doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    errors.push(`${file}: invalid JSON: ${e.message}`);
    continue;
  }
  if (!isObligationFormat(doc)) continue; // heterogeneous legacy contract: not this format
  checked++;
  const bad = (msg) => errors.push(`${file}: ${msg}`);
  if (seenContracts.has(doc.contract)) bad(`duplicate contract ${doc.contract}`);
  seenContracts.add(doc.contract);
  if (!["NOT_EXECUTED", "PARTIAL", "VERIFIED"].includes(doc.status)) bad(`bad status ${doc.status}`);
  if (typeof doc.source !== "string" || !doc.source) bad("source must be a non-empty path");
  else if (!existsSync(join(root, doc.source))) bad(`source ${doc.source} does not exist`);
  const ids = new Set();
  for (const c of doc.cases) {
    if (!/^[A-Z][A-Z0-9]*-[0-9]+$/.test(c.id ?? "")) bad(`bad case id ${c.id}`);
    if (ids.has(c.id)) bad(`duplicate case id ${c.id}`);
    ids.add(c.id);
    if (!c.obligation) bad(`${c.id}: missing obligation`);
    if (!["positive", "negative"].includes(c.kind)) bad(`${c.id}: bad kind ${c.kind}`);
    if (!["NOT_EXECUTED", "PASS", "FAIL"].includes(c.status)) bad(`${c.id}: bad status ${c.status}`);
    if (c.status === "PASS" && !c.evidence) bad(`${c.id}: PASS requires evidence`);
    if (c.status === "NOT_EXECUTED" && c.evidence) bad(`${c.id}: NOT_EXECUTED must not carry evidence`);
  }
  if (doc.status === "VERIFIED" && doc.cases.some((c) => c.status !== "PASS")) {
    bad("VERIFIED requires every case PASS");
  }
  if (doc.status === "NOT_EXECUTED" && doc.cases.some((c) => c.status === "PASS")) {
    bad("NOT_EXECUTED contract must not contain PASS cases");
  }
}

if (checked === 0) errors.push("no obligation-format files found in conformance/");

// Per-chapter coverage: every numbered spec/*.md chapter must be the
// `source` of at least one obligation-format file.
const coveredSources = new Set();
for (const file of files) {
  try {
    const doc = JSON.parse(readFileSync(join(dir, file), "utf8"));
    if (isObligationFormat(doc) && typeof doc.source === "string") coveredSources.add(doc.source);
  } catch { /* reported above */ }
}
for (const file of readdirSync(join(root, "spec")).filter((f) => /^\d\d-.*\.md$/.test(f)).sort()) {
  if (!coveredSources.has(`spec/${file}`)) errors.push(`spec/${file}: no obligation file references this chapter`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`ATTOXP_OBLIGATIONS_PASS files=${checked}`);

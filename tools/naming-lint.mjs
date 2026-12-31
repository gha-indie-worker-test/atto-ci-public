#!/usr/bin/env node
// Naming-migration lint: new code must use .atto, atto-*, atto-lang.
// Legacy oreslang / .ores references are allowed only in allowlisted
// legacy paths (historical fixtures, migration docs, this tool).
// Usage: node tools/naming-lint.mjs [file...]   (default: git diff --name-only HEAD)
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";

const ALLOWLIST = [
  /^legacy\//,
  /^docs\/phase-1-migration-audit/,
  /^tools\/naming-lint\.mjs$/,
  // References the actual historical binary name oreslang-llvmc and the
  // atto-source.llvm checkout path; preserved per that repo's README.
  /^tools\/run-negative-cases\.mjs$/,
  // Same historical binary name (oreslang-llvmc) for guest execution.
  /^tools\/run-arith-guest\.mjs$/,
  // Same historical binary name (oreslang-llvmc) for litmus guest execution.
  /^tools\/run-arith-litmus\.mjs$/,
  /^conformance\/arithmetic-litmus-results\.json$/,
  /^conformance\/negative\/guest-results\.json$/,
  /^tests\/naming-lint\.test\.mjs$/,
  /^\.github\/workflows\/naming-lint\.yml$/,
  /^grammar\/grammar\.ebnf$/,
  /^grammar\/README\.md$/,
  /^conformance\/negative\/legacy-ores-extension\.atto$/,
  // Generated evidence: diagnostics quote the real oreslang-llvmc binary.
  /^conformance\/negative\/results\.json$/,
  /^spec\/19-observed-status/,
  /^spec\/16-lexical/,
  // Defines the legacy manifest and extension fallback, so it must name them.
  /^spec\/09-modules-and-aot\.md$/,
  /^spec\/12-open-questions/,
  /^decisions\//,
];

const PATTERNS = [
  {re: /\boreslang\b/i, label: "legacy name 'oreslang'"},
  {re: /\.ores\b/, label: "legacy extension '.ores'"},
  {re: /ores-truffle-oreslang/, label: "legacy org 'ores-truffle-oreslang'"},
];

export function checkFile(path, contents) {
  if (ALLOWLIST.some((re) => re.test(path))) return [];
  const hits = [];
  contents.split("\n").forEach((line, i) => {
    for (const {re, label} of PATTERNS) {
      if (re.test(line)) hits.push(`${path}:${i + 1}: ${label}`);
    }
  });
  return hits;
}

function main() {
  const args = process.argv.slice(2);
  const files = args.length
    ? args
    : execFileSync("git", ["diff", "--name-only", "HEAD"], {encoding: "utf8"})
        .split("\n").filter(Boolean);
  const hits = [];
  for (const file of files) {
    try {
      hits.push(...checkFile(file, readFileSync(file, "utf8")));
    } catch {
      // Binary or deleted file: nothing to lint.
    }
  }
  if (hits.length) {
    console.error(hits.join("\n"));
    process.exit(1);
  }
  console.log(`ATTOXP_NAMING_LINT_PASS files=${files.length}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();

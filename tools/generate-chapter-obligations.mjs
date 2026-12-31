#!/usr/bin/env node
// Generate per-chapter conformance obligation files for every numbered
// spec/*.md chapter. Idempotent: existing files are left untouched, so
// hand-authored obligations always win. All generated cases are
// NOT_EXECUTED — they state what must be proven, not that it is.
// Run from repo root: node tools/generate-chapter-obligations.mjs
import {existsSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const specDir = join(root, "spec");
const confDir = join(root, "conformance");

// [filename, positive obligation, negative obligation]
const CHAPTERS = [
  ["00-scope-and-status.md", "normative vocabulary and maturity labels are applied consistently across chapters", "a chapter claiming a maturity label it does not have is rejected by spec-lint"],
  ["01-source-and-syntax.md", "source files parse per grammar/grammar.ebnf declarations and statements", "a declaration outside the grammar is rejected with a diagnostic"],
  ["02-types-and-patterns.md", "types, generics and patterns type-check per chapter 02", "a pattern that does not match the scrutinee type is rejected"],
  ["03-functions-and-effects.md", "functions, methods and effects compose per chapter 03", "an effectful call in a pure context is rejected"],
  ["04-ownership-and-memory.md", "ownership, borrowing and lifetime rules are enforced by the borrow checker", "use-after-move is rejected"],
  ["05-actors-and-state.md", "actor state is sealed and only messages cross actor boundaries", "direct sealed-state access outside handle_state is rejected"],
  ["06-async-and-scheduling.md", "await suspends the logical computation without parking a carrier", "a mutable loan across await is rejected"],
  ["07-errors-and-failure.md", "throw/raise/panic/recovery semantics are uniform across backends", "an unhandled panic in a guest actor is contained, not propagated to the host"],
  ["08-isolation-and-permissions.md", "capability admission is checked before privileged operations", "an operation without the required capability is rejected before execution"],
  ["09-modules-and-aot.md", "module/package import resolution is deterministic and AOT-safe", "an unregistered or unsealed module import is rejected at build time"],
  ["10-dop-and-realtime.md", "DOP layouts and realtime profiles are admitted only where certified", "a realtime claim without timing evidence is rejected"],
  ["11-conformance.md", "conformance evidence is recorded per backend on the exact head", "host-only evidence is not accepted as guest conformance"],
  ["12-open-questions.md", "open questions carry an explicit DECIDED/TARGET/PROPOSED/UNRESOLVED classification", "a DECIDED claim without a Reviewed-by link is rejected by spec-lint"],
  ["13-supervisor-hierarchies.md", "supervisor restarts children without losing ActorRef identity", "a child cannot access its supervisor's sealed state"],
  ["14-actor-pipeline-factories.md", "pipeline factories connect actors with typed connections", "a connection with mismatched message types is rejected"],
  ["15-nested-actor-pipelines.md", "nested pipeline builders scope supervision correctly", "a nested pipeline escaping its scope is rejected"],
  ["16-lexical-and-grammar-reference.md", "lexical rules (comments, identifiers, literals) match grammar/grammar.ebnf", "a nested block comment deeper than 128 is rejected"],
  ["17-primitives-and-core-types.md", "primitive types and checked arithmetic behave per chapter 17", "integer overflow is an ordinary guest error, never silent wrapping"],
  ["18-runtime-guarantees.md", "runtime guarantees (failure, restart, termination) hold on guest execution", "a terminated actor's ActorRef reports TERMINATED, not stale state"],
  ["19-observed-status-2026-11-03.md", "observed backend status is recorded with exact revisions", "an observed-status claim without a revision is rejected"],
  ["20-virtual-actors-directory-inspection.md", "virtual actors resolve by logical identity through the directory", "inspection does not activate an actor"],
  ["21-semantic-floor-and-parity.md", "the semantic floor is implemented identically on all backends", "a backend diverging from the semantic floor fails parity"],
  ["22-canonical-removed-operators.md", "canonical operator spellings are accepted", "a removed operator is rejected, not silently reinterpreted"],
  ["22-concurrency-and-shared-ownership.md", "concurrent actors share ownership only via checked arenas", "unfenced shared-memory access is rejected"],
  ["22-persistent-actors-and-storage.md", "durable actors restore state through storage adapters", "restoring without verifying the stored envelope is rejected"],
  ["23-browser-compiler-profile.md", "the browser compiler profile admits only its documented subset", "a construct outside the browser profile is rejected with a diagnostic"],
  ["23-effects-and-lifetimes.md", "effects and lifetimes compose with actor-domain borrow safety", "an effect escaping its lifetime scope is rejected"],
  ["23-functors-and-nested-adts.md", "functors and nested ADTs type-check with checked return types", "a nested ADT with an unchecked return type is rejected"],
  ["23-keyword-taxonomy-and-highlighting.md", "keyword roles are classified consistently for highlighting", "a reserved keyword used as an identifier is rejected"],
  ["23-pull-push-and-lazy-collections.md", "pull/push collections fuse lazily within bounded admission", "an unbounded lazy collection is rejected"],
  ["23-range-iteration-and-value-blocks.md", "range iteration and value-producing blocks evaluate per chapter 23", "a value block that does not produce a value is rejected"],
  ["24-aot-zero-gc-controlled-dynamism.md", "sealed full AOT builds produce no interpreter/JIT fallback", "runtime source compilation in a sealed AOT build is rejected"],
  ["25-receive-invocation-stacks.md", "receive-invocation stacks are task-owned and bounded", "a receive stack escaping its task is rejected"],
  ["26-bytes-and-async-tcp.md", "bytes and async TCP/file I/O are nonblocking", "a blocking TCP call on a carrier is rejected"],
  ["27-actor-heaps-stacks-and-hot-upgrade.md", "actor heaps/stacks support same-incarnation hot upgrade", "an unsigned upgrade artifact is rejected before loading"],
  ["27-aot-overloads-nested-and-binary-patterns.md", "AOT overloads resolve nested and binary patterns deterministically", "an ambiguous overload is rejected"],
  ["27-atomics-and-receive-only-serialization.md", "atomics respect happens-before and receive-only serialization", "a data race on an atomic is rejected"],
  ["27-channel-immediate-probes.md", "immediate channel probes recover ownership without suspension", "a probe that suspends the caller is rejected"],
  ["27-collection-layout-named-generics.md", "named-generic collection layouts are deterministic", "a layout with an unbound generic parameter is rejected"],
  ["27-conditional-expression-modes.md", "imperative conditionals produce values per chapter 27", "a conditional with mismatched branch types is rejected"],
  ["27-implicit-const-and-const-mut.md", "type-first const and const mut instances behave per chapter 27", "implicit default initialization of a const is rejected"],
  ["27-inferred-lifetimes.md", "lifetimes are inferred without apostrophe markers", "an apostrophe lifetime marker is rejected"],
  ["27-inverted-structs-classes-aot-jit.md", "inverted structs/classes lower under AOT rules", "a JIT-only inverted struct is rejected in sealed AOT"],
  ["27-loops-and-iteration.md", "loops and iteration respect control-flow boundaries", "a break/continue outside a loop is rejected"],
  ["27-optional-and-named-arguments.md", "optional and named arguments bind deterministically", "a duplicate named argument is rejected"],
  ["27-root-object-actor-lifecycle.md", "root object/actor lifecycle is deterministic", "a second root actor is rejected"],
  ["27-telemetry-source-identity-and-tracing.md", "telemetry carries stable source identity", "telemetry without source identity is rejected"],
  ["27-typed-enum-pattern-aliases.md", "typed enum messages and whole-variant aliases pattern-match", "a partial-variant alias is rejected"],
  ["27-value-conditionals-and-do-if.md", "value conditionals and imperative if...do evaluate per chapter 27", "a do-if with a non-boolean condition is rejected"],
  ["28-explicit-initialization-no-implicit-defaults.md", "every value is explicitly initialized", "implicit default initialization is rejected"],
  ["28-fatal-fault-containment-evidence.md", "fatal faults are contained with evidence", "a fatal fault escaping containment is rejected"],
  ["29-guard.md", "guard narrows flow without else/then/fi", "a guard with an else branch is rejected"],
];

const present = new Set(readdirSync(specDir).filter((f) => f.endsWith(".md")));
const missing = CHAPTERS.map(([f]) => f).filter((f) => !present.has(f));
if (missing.length) {
  console.error(`chapter files missing from spec/: ${missing.join(", ")}`);
  process.exit(1);
}

const groupIndex = new Map();
for (const [file] of CHAPTERS) {
  const num = file.slice(0, 2);
  groupIndex.set(num, (groupIndex.get(num) ?? 0) + 1);
}
const groupSeen = new Map();
let created = 0, skipped = 0;
for (const [file, positive, negative] of CHAPTERS) {
  const num = file.slice(0, 2);
  const slug = file.slice(3, -3);
  const contract = `chapter-${num}-${slug}-v1`;
  const out = join(confDir, `${contract}.json`);
  if (existsSync(out)) { skipped++; continue; }
  // Unique case-id prefix: CH22 for the first chapter 22, CH22B, CH22C...
  const seen = (groupSeen.get(num) ?? 0) + 1;
  groupSeen.set(num, seen);
  const prefix = groupIndex.get(num) > 1 ? `CH${num}${String.fromCharCode(64 + seen)}` : `CH${num}`;
  const doc = {
    schema_version: 1,
    contract,
    status: "NOT_EXECUTED",
    note: "Generated by tools/generate-chapter-obligations.mjs. All cases NOT_EXECUTED: no guest evidence yet.",
    source: `spec/${file}`,
    cases: [
      {id: `${prefix}-01`, obligation: positive, kind: "positive", status: "NOT_EXECUTED"},
      {id: `${prefix}-02`, obligation: negative, kind: "negative", status: "NOT_EXECUTED"},
    ],
  };
  writeFileSync(out, JSON.stringify(doc, null, 2) + "\n");
  created++;
}
console.log(`CHAPTER_OBLIGATIONS created=${created} skipped=${skipped} total=${CHAPTERS.length}`);

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { ASSETS } from "../.github/scripts/package-playground.mjs";
import { resolve } from "node:path";

const root = resolve(process.cwd(), process.env.ATTO_RENDERED_SITE_ROOT || "_site");
const slugs = [
  "01-language-design", "02-compiler-architecture",
  "03-memory-ownership-and-zero-gc", "04-actor-runtime-and-concurrency",
  "05-portable-aot-and-backends", "06-type-system-and-static-guarantees",
  "07-execution-context-and-scheduling", "08-durable-actors-and-hot-upgrades",
  "09-multi-tenant-isolation-and-security", "10-performance-and-conformance",
  "11-async-programming-and-structured-concurrency",
  "12-standard-library",
  "13-compile-time-programming",
  "14-browser-execution",
  "15-mobile-desktop",
  "17-atto-theatre",
  "18-distributed-state",
  "19-event-sourcing-cqrs",
  "20-location-transparent-actors",
  "21-fault-tolerance",
  "22-actor-modular-monolith",
  "23-cpu-cache-locality",
  "24-data-oriented-layouts",
  "25-deterministic-reclamation",
  "26-numa-affinity",
  "27-flattened-value-types",
  "28-tail-latency",
  "29-escape-analysis",
  "30-correct-by-construction",
  "31-ownership-verification",
  "32-verified-scheduling",
  "33-deadlock-concurrency",
  "34-safe-arithmetic",
  "35-translation-validation",
  "36-safety-critical",
  "37-platform-engineering",
  "38-actor-orchestration",
  "39-actor-observability",
  "40-serverless-actors",
  "41-backpressure",
  "42-resource-accounting",
  "43-rolling-upgrades",
  "44-ai-assisted-engineering",
  "45-semantic-indexing",
  "46-polyglot-proxy-actors",
  "47-durable-ai-agents",
  "48-incremental-compilation",
  "49-financial-systems",
  "50-embedded-state",
  "51-avoid-cpu-cache-thrashing",
  "52-custom-heap-allocations",
  "53-atto-index-rs",
  "54-vs-rust",
  "55-vs-go",
  "56-vs-java",
  "57-vs-erlang",
  "58-vs-elixir",
  "59-vs-pony",
  "60-vs-zig",
  "61-vs-cpp",
  "62-vs-akka",
  "63-vs-vertx",
  "64-vs-orleans",
  "65-vs-kubernetes",
  "66-vs-seastar",
  "67-vs-temporal",
  "68-vs-ray",
  "69-rapid-actor-deployment",
  "70-par-inspired-actor-protocols",
  "71-actor-boundary-law"
];
const required = [
  "whitepapers/index.html",
  "whitepapers/16-distributed-actor-services.html",
  "whitepapers/README.html",
  "whitepapers/STATUS.html",
  "whitepapers/AUDIT.html",
  "whitepapers/assets/css/whitepapers.css",
  ...slugs.map(slug => "whitepapers/" + slug + ".html"),
  ...[
    "01-semantic-layers.svg", "02-compiler-pipeline.svg",
    "03-memory-ownership.svg", "04-actor-runtime.svg",
    "05-backend-conformance.svg", "06-type-guarantees.svg",
    "07-execution-context.svg", "08-hot-upgrade.svg",
    "09-tenant-security.svg", "10-performance-evidence.svg",
    "11-structured-concurrency.svg",
  "12-standard-library.svg",
  "13-compile-time-programming.svg",
  "14-browser-execution.svg",
  "15-mobile-desktop.svg",
  "17-atto-theatre.svg",
  "18-distributed-state.svg",
  "19-event-sourcing-cqrs.svg",
  "20-location-transparent-actors.svg",
  "21-fault-tolerance.svg",
  "22-actor-modular-monolith.svg",
  "23-cpu-cache-locality.svg",
  "24-data-oriented-layouts.svg",
  "25-deterministic-reclamation.svg",
  "26-numa-affinity.svg",
  "27-flattened-value-types.svg",
  "28-tail-latency.svg",
  "29-escape-analysis.svg",
  "30-correct-by-construction.svg",
  "31-ownership-verification.svg",
  "32-verified-scheduling.svg",
  "33-deadlock-concurrency.svg",
  "34-safe-arithmetic.svg",
  "35-translation-validation.svg",
  "36-safety-critical.svg",
  "37-platform-engineering.svg",
  "38-actor-orchestration.svg",
  "39-actor-observability.svg",
  "40-serverless-actors.svg",
  "41-backpressure.svg",
  "42-resource-accounting.svg",
  "43-rolling-upgrades.svg",
  "44-ai-assisted-engineering.svg",
  "45-semantic-indexing.svg",
  "46-polyglot-proxy-actors.svg",
  "47-durable-ai-agents.svg",
  "48-incremental-compilation.svg",
  "49-financial-systems.svg",
  "50-embedded-state.svg",
  "51-avoid-cpu-cache-thrashing.svg",
  "52-custom-heap-allocations.svg",
  "53-atto-index-rs.svg",
  "54-vs-rust.svg",
  "55-vs-go.svg",
  "56-vs-java.svg",
  "57-vs-erlang.svg",
  "58-vs-elixir.svg",
  "59-vs-pony.svg",
  "60-vs-zig.svg",
  "61-vs-cpp.svg",
  "62-vs-akka.svg",
  "63-vs-vertx.svg",
  "64-vs-orleans.svg",
  "65-vs-kubernetes.svg",
  "66-vs-seastar.svg",
  "67-vs-temporal.svg",
  "68-vs-ray.svg",
  "69-rapid-actor-deployment.svg",
  "70-par-inspired-actor-protocols.svg",
  "70-par-progress-boundary.svg",
  "71-actor-boundary-law.svg",
  "71-invalidation-boundaries.svg",
  "71-verification-boundary.svg"
  ].map(file => "whitepapers/assets/" + file)
];
for (const path of required) {
  assert.ok(existsSync(resolve(root, path)), "Jekyll output missing: " + path);
}
const index = readFileSync(resolve(root, "whitepapers/index.html"), "utf8");
assert.ok(index.includes("11 foundational papers · 60 additional research papers"), "landing page count not rendered");
assert.ok(index.includes("16-distributed-actor-services.html") && !index.includes("Planned research papers"), "index must include all current tracks");
assert.ok(index.includes('href="#main-content"') && index.includes('id="main-content"'), "index skip link not rendered");
for (const slug of slugs) {
  const html = readFileSync(resolve(root, "whitepapers", slug + ".html"), "utf8");
  assert.ok(html.includes("<!doctype html>"), slug + ": document shell missing");
  assert.ok(html.includes('<article class="wp-article" id="paper-content">'), slug + ": shared layout not applied");
  assert.ok(html.includes("<figure class=\"wp-figure\">"), slug + ": figure not rendered");
  assert.ok(html.includes("<img "), slug + ": figure image missing");
  assert.ok(html.includes('href="#paper-content"') && html.includes('rel="canonical"'), slug + ": skip link or canonical URL missing");
  assert.ok(html.includes("Open full-size diagram (SVG)") && html.includes('href="/whitepapers/assets/'), slug + ": full-size diagram link missing");
  assert.ok(!html.includes("{{ content }}") && !html.includes("{{ page.title"), slug + ": unresolved Liquid template");
}
const extended = readFileSync(resolve(root, "whitepapers/16-distributed-actor-services.html"), "utf8");
assert.ok(extended.includes("<!doctype html>") && extended.includes('rel="canonical"') && extended.includes('id="main-content"'), "standalone paper must render");
const css = readFileSync(resolve(root, "whitepapers/assets/css/whitepapers.css"), "utf8");
assert.ok(css.includes("@media(max-width:680px)") && css.includes("prefers-reduced-motion"), "responsive/reduced-motion rules missing");
// The rendered Jekyll tree is also what the legacy Pages branch publisher
// would expose. Validate its *actual output*, not just the exclusion syntax.
// The protected release packager separately enforces the stricter allowlist.
const documentation = readdirSync(resolve(process.cwd(), "play/docs"))
  .filter(name => name.endsWith(".md"));
for (const name of documentation) {
  if (ASSETS.includes("docs/" + name)) continue; // reviewed public compiler contract
  for (const outputName of [name, name.replace(/\.md$/i, ".html")]) {
    assert.ok(!existsSync(resolve(root, "play/docs", outputName)),
      "Unapproved internal documentation in Jekyll output: " + outputName);
  }
}
console.log("PASS: Jekyll output excludes unapproved internal playground docs.");

console.log("PASS: Jekyll rendered " + required.length + " required assets, " + slugs.length + " paper pages using the shared layout and one standalone paper, figure markup, CSS and landing page.");

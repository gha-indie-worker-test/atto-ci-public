import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { assertPaperInventory, inventorySelfTest } from "./whitepaper-inventory.mjs";
import { dirname, resolve } from "node:path";

const root = process.cwd();
const figures = [
  "01-semantic-layers.svg",
  "02-compiler-pipeline.svg",
  "03-memory-ownership.svg",
  "04-actor-runtime.svg",
  "05-backend-conformance.svg",
  "06-type-guarantees.svg",
  "07-execution-context.svg",
  "08-hot-upgrade.svg",
  "09-tenant-security.svg",
  "10-performance-evidence.svg", "11-structured-concurrency.svg",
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
];
const slugs = [
  "01-language-design", "02-compiler-architecture",
  "03-memory-ownership-and-zero-gc", "04-actor-runtime-and-concurrency",
  "05-portable-aot-and-backends", "06-type-system-and-static-guarantees",
  "07-execution-context-and-scheduling", "08-durable-actors-and-hot-upgrades",
  "09-multi-tenant-isolation-and-security", "10-performance-and-conformance", "11-async-programming-and-structured-concurrency",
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
const inventoryControls = inventorySelfTest();
const expectedPaperSources = [...slugs.map(slug => slug + ".md"), "16-distributed-actor-services.html"];
const actualPaperCount = assertPaperInventory(
  readdirSync(resolve(root, "whitepapers"), { withFileTypes: true })
    .map(entry => ({ name: entry.name, regular: entry.isFile() })),
  expectedPaperSources
);
assert.equal(actualPaperCount, 71, "current numbered source inventory");
console.log("PASS: " + actualPaperCount + " numbered paper sources; " + inventoryControls + " inventory negative controls.");
const required = [
  "whitepapers/index.html", "whitepapers/16-distributed-actor-services.html", "whitepapers/README.md", "whitepapers/STATUS.md", "whitepapers/AUDIT.md",
  "scripts/check-whitepapers-build.mjs", ".github/workflows/whitepapers.yml",
  "_layouts/whitepaper.html", "whitepapers/assets/css/whitepapers.css",
  ...figures.map(name => "whitepapers/assets/" + name),
  ...slugs.map(slug => "whitepapers/" + slug + ".md")
];
for (const file of required) {
  assert.ok(existsSync(resolve(root, file)), "missing required publication file: " + file);
}
const mdFiles = required.filter(file => file.endsWith(".md"));
const permalinks = new Set();
for (const file of mdFiles) {
  const body = readFileSync(resolve(root, file), "utf8");
  assert.ok(body.startsWith("---\n"), file + ": missing Jekyll front matter");
  const closing = body.indexOf("\n---\n", 4);
  assert.ok(closing >= 0, file + ": unterminated Jekyll front matter");
  const front = body.slice(4, closing);
  assert.ok(front.includes("title:"), file + ": front matter has no title");
  assert.ok(front.includes("layout: whitepaper"), file + ": shared paper layout missing");
  const line = front.split("\n").find(value => value.startsWith("permalink:"));
  assert.ok(line, file + ": front matter has no permalink");
  const permalink = line.slice("permalink:".length).trim();
  assert.ok(!permalinks.has(permalink), "duplicate permalink: " + permalink);
  permalinks.add(permalink);
  const fences = body.split("\n").filter(value => value.startsWith("```")).length;
  assert.equal(fences % 2, 0, file + ": unbalanced fenced code blocks");
  if (slugs.some(slug => file.includes(slug))) {
    assert.ok(body.includes("Status:**") || body.includes("Status:"), file + ": missing status declaration");
    const match = body.match(/<img[^>]+src="\/whitepapers\/assets\/([^"]+)"[^>]*>/);
    assert.ok(match, file + ": missing architecture figure");
    assert.ok(match[0].includes(" alt=\"") && !match[0].includes('alt=""'), file + ": figure needs descriptive alt text");
    assert.ok(match[0].includes('loading="lazy"') && match[0].includes('decoding="async"'), file + ": figure should load lazily");
    assert.ok(existsSync(resolve(root, "whitepapers/assets", match[1])), file + ": figure file missing");
    assert.ok(body.includes('href="/whitepapers/assets/' + match[1] + '"') && body.includes('Open full-size diagram (SVG)'), file + ": missing accessible full-size figure link");
  }
  for (const [, href] of body.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:https?:|mailto:|#|data:)/i.test(href)) continue;
    const clean = href.split("#")[0].split("?")[0];
    if (!clean) continue;
    let target = resolve(dirname(resolve(root, file)), decodeURIComponent(clean));
    if (!existsSync(target) && clean.endsWith(".html")) target = target.slice(0, -5) + ".md";
    assert.ok(existsSync(target), file + ": broken relative source link: " + href);
  }
}
for (const name of figures) {
  const svg = readFileSync(resolve(root, "whitepapers/assets", name), "utf8");
  assert.ok(svg.includes("<svg ") && svg.includes('role="img"'), name + ": SVG lacks image role");
  assert.ok(svg.includes("<title ") && svg.includes("<desc "), name + ": SVG needs accessible title and description");
  assert.ok(!/<script\b|<foreignObject\b|(?:href|xlink:href)\s*=|<[^>]+\bon[a-z]+\s*=|javascript\s*:/i.test(svg), name + ": active or external SVG content is prohibited");
}
const page = readFileSync(resolve(root, "whitepapers/index.html"), "utf8");
assert.ok(page.toLowerCase().startsWith("<!doctype html>"));
assert.ok(page.includes('href="/whitepapers/assets/css/whitepapers.css"'));
for (const slug of slugs) assert.ok(page.includes(slug + ".html"), "landing page missing paper link: " + slug);
const extended = readFileSync(resolve(root, "whitepapers/16-distributed-actor-services.html"), "utf8");
assert.ok(extended.includes("<!doctype html>") && extended.includes("Research proposal") && extended.includes('rel="canonical"') && extended.includes('href="#main-content"') && extended.includes('id="main-content"') && !/<script\b/i.test(extended), "extended paper metadata and accessible static markup");
assert.equal(new Set([...page.matchAll(/Read paper (\d{2}) ↗/g)].map(m => m[1])).size, 71, "distinct paper numbers");
const layout = readFileSync(resolve(root, "_layouts/whitepaper.html"), "utf8");
const workflow = readFileSync(resolve(root, ".github/workflows/whitepapers.yml"), "utf8");
assert.ok(workflow.includes("actions/jekyll-build-pages@44a6e6beabd48582f863aeeb6cb2151cc1716697") && workflow.includes("node scripts/check-whitepapers-build.mjs"), "workflow must run the actual Jekyll build and rendered-output check");
assert.ok(layout.includes("{{ content }}") && layout.includes("whitepapers.css"), "shared layout must render content and shared styles");
assert.ok(layout.includes('class="wp-skip-link" href="#paper-content"') && layout.includes('rel="canonical"'), "paper layout must support skip links and canonical URLs");
const accessibleCSS = readFileSync(resolve(root, "whitepapers/assets/css/whitepapers.css"), "utf8");
assert.ok(accessibleCSS.includes("a:focus-visible") && accessibleCSS.includes(".wp-figure figcaption a"), "keyboard focus and diagram links need styles");
assert.ok(page.includes("distinguish language design goals from implemented behavior"));
assert.ok(page.includes("11 foundational papers · 60 additional research papers") && page.includes("11-async-programming-and-structured-concurrency.html"), "landing page must index paper 11");
assert.ok(page.includes("16-distributed-actor-services.html") && !page.includes("Planned research papers"), "index must include the extended paper and no stale roadmap");
assert.ok(page.includes('class="wp-skip-link" href="#main-content"') && page.includes('id="main-content"'), "landing page must support keyboard skip navigation");
const paperReadLinks = [...page.matchAll(/Read paper \d{2} ↗/g)];
assert.equal(paperReadLinks.length, slugs.length + 1, "each paper must have a distinct accessible link label");
const paper11 = readFileSync(resolve(root, "whitepapers/11-async-programming-and-structured-concurrency.md"), "utf8");
assert.ok(paper11.includes("Cancellation is a protocol") && paper11.includes("Backend conformance matrix"), "paper 11 must cover cancellation protocol and conformance");
const audit = readFileSync(resolve(root, "whitepapers/AUDIT.md"), "utf8");
assert.ok(audit.includes("Graphics inventory") && audit.includes("Published baseline and deployment receipt") && audit.includes("Verification policy"), "audit report should document diagrams and publication gates");
console.log("PASS: " + required.length + " files, " + mdFiles.length + " Markdown documents, " +
  figures.length + " accessible SVGs, unique permalinks, local links, and landing-page navigation.");

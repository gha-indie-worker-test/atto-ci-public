import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';
import { PUBLICATION_ASSETS } from './package-playground.mjs';

const html = readFileSync(new URL('../../deck/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../deck/deck.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../deck/deck.js', import.meta.url), 'utf8');

test('the reviewed deck is exactly three allowlisted assets, with eleven unique slides', () => {
  assert.deepEqual(PUBLICATION_ASSETS.filter(x => x.startsWith('deck/')),
    ['deck/index.html', 'deck/deck.css', 'deck/deck.js']);
  const ids = [...html.matchAll(/data-slide="([0-9]+)"/g)].map(x => Number(x[1]));
  assert.deepEqual(ids, Array.from({length:11}, (_,i) => i+1));
  for (let i = 1; i <= 11; i++) {
    assert.match(html, new RegExp('id="slide-' + i + '-title"'));
    assert.match(html, new RegExp('aria-labelledby="slide-' + i + '-title"'));
  }
  assert.match(html, /Atto Programming Language/);
  assert.match(html, /Durable Objects/);
  assert.match(html, /Temporal-style/);
  assert.match(html, /Secure multitenant compute/);
  assert.match(html, /not literal Rust source compatibility/);
  assert.match(html, /BEAM is not simply/);
  assert.match(html, /not a claim of feature parity/);
  assert.doesNotMatch(html, /href="\/deck\/"/);
});

test('cover uses the exact ownership, native actors, and stateful positioning', () => {
  const start = html.indexOf('<p class="hero-summary">');
  const end = html.indexOf('</p>', start);
  assert.ok(start >= 0 && end > start);
  const cover = html.slice(start, end + 4);
  assert.match(cover, /<p class="hero-summary"><strong>Ownership-aware\.<\/strong><br><strong><em>True native actors\.<\/em><\/strong><br>For <strong>Stateful systems\.<\/strong><\/p>/);
  assert.doesNotMatch(cover, /Ownership-aware code\.|True actors\.|Stateful systems by design\./);
});

test('positioning and concurrency slides describe the Erlang + Rust ambition', () => {
  const slide4Start = html.indexOf('data-slide="4"');
  const slide5Start = html.indexOf('data-slide="5"', slide4Start);
  const slide6Start = html.indexOf('data-slide="6"', slide5Start);
  assert.ok(slide4Start >= 0 && slide5Start > slide4Start && slide6Start > slide5Start);
  const positioning = html.slice(slide4Start, slide5Start);
  const concurrency = html.slice(slide5Start, slide6Start);
  assert.match(positioning, /AttoPL is Erlang<br><span class="gradient-text">\+ Rust<\/span>/);
  assert.match(positioning, /supplant runtimes like Erlang\/Elixir, Java, Node\.js, Golang, and Python/);
  assert.match(positioning, /especially competitive for stateful \(not stateless\) backend services/);
  assert.match(positioning, /competing as a systems language for long-running processes is a goal/);
  assert.doesNotMatch(positioning, /Rust is the inspiration|Erlang is the challenge/);
  assert.match(concurrency, /separate heaps and stacks per actor/);
  assert.match(concurrency, /fault isolation and easier hot swapping/);
  assert.match(concurrency, /multiple threads in the main control flow and within actors/);
  assert.match(concurrency, /parallel message processing with checked state access/);
  assert.match(concurrency, /Actor isolation \+ checked state access/);
  assert.doesNotMatch(concurrency, /The ambition: run actors across multiple threads/);
});

test('security slide replaces the React/Python opinion slide with the TenantVM platform vision', () => {
  const slide8Start = html.indexOf('data-slide="8"');
  const slide9Start = html.indexOf('data-slide="9"', slide8Start);
  assert.ok(slide8Start >= 0 && slide9Start > slide8Start);
  const security = html.slice(slide8Start, slide9Start);
  assert.match(security, /SECURITY &amp; PLATFORM VISION/);
  assert.match(security, /untrusted guest code/);
  assert.match(security, /TenantVMs/);
  assert.match(security, /Virtual hardware/);
  assert.match(security, /Guest-code platforms/);
  assert.match(security, /faster, more secure browsers with a smaller memory footprint/);
  assert.match(security, /Temporal-like workflow engine/);
  assert.match(security, /Cloudflare Durable Objects-like platform/);
  assert.match(security, /New OSes &amp; microVMs/);
  assert.match(security, /Better than V8 for secure, memory-efficient multi-tenant code running in the same OS process/);
  assert.match(security, /requires rigorous security review/);
  assert.match(security, /reproducible benchmarks/);
  assert.equal([...security.matchAll(/class="security-card"/g)].length, 6);
  assert.doesNotMatch(security, /React|Python|opinion-cards|opinion-card|python-icon/);
  assert.match(css, /\.security-grid \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.doesNotMatch(css, /\.opinion-card|\.python-icon/);
});

test('CSP and reviewed local-only JS and CSS retain the release boundary', () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'/);
  assert.equal([...html.matchAll(/<script\b/gi)].length, 1);
  assert.match(html, /<script src="\.\/deck\.js" defer><\/script>/);
  assert.doesNotMatch(html, /\bon[a-z]+\s*=|<iframe\b|<object\b|<embed\b|javascript\s*:/i);
  assert.doesNotMatch(css, /@import\b|url\s*\(/i);
  assert.doesNotMatch(js, /\beval\s*\(|\bfetch\s*\(|XMLHttpRequest|WebSocket|innerHTML\s*=|document\.write/);
  assert.doesNotThrow(() => new Script(js, { filename: 'deck/deck.js' }));
  assert.match(css, /@media print/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@media \(max-width: 700px\)/);
});

test('keyboard, hash, touch, and button navigation move to the correct visible slide', () => {
  class ElementStub {
    constructor() {
      this.hidden = false;
      this.dataset = {};
      this.attrs = new Map();
      this.listeners = {};
      this.firstChild = { textContent: '01 ' };
    }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    setAttribute(key, value) { this.attrs.set(key, value); }
    removeAttribute(key) { this.attrs.delete(key); }
    getAttribute(key) { return this.attrs.get(key); }
    closest() { return null; }
  }
  const slides = Array.from({length:11}, () => new ElementStub());
  const jumps = Array.from({length:11}, () => new ElementStub());
  const elements = {
    '.deck-shell': new ElementStub(),
    '.slide-count': new ElementStub(),
    '.slide-stage': new ElementStub(),
    '.progress-track': new ElementStub()
  };
  const buttons = {
    previous: new ElementStub(),
    next: new ElementStub(),
    fullscreen: new ElementStub()
  };
  const documentListeners = {}, windowListeners = {};
  const document = {
    querySelector: name => elements[name],
    querySelectorAll: name => name === '.slide[data-slide]' ? slides : name === '.slide-jump a' ? jumps : [],
    getElementById: id => buttons[id],
    addEventListener: (name, fn) => { documentListeners[name] = fn; },
    fullscreenEnabled: false,
    title: ''
  };
  const window = {
    location: {hash: '#/1'},
    addEventListener: (name, fn) => { windowListeners[name] = fn; }
  };
  runInNewContext(js, { document, window, Element: ElementStub });
  assert.equal(slides[0].hidden, false);
  assert.equal(slides[1].hidden, true);
  assert.equal(buttons.previous.disabled, true);
  assert.equal(elements['.progress-track'].getAttribute('aria-valuenow'), '1');

  buttons.next.listeners.click();
  assert.equal(window.location.hash, '#/2');
  windowListeners.hashchange();
  assert.equal(slides[0].hidden, true);
  assert.equal(slides[1].hidden, false);
  assert.equal(jumps[1].getAttribute('aria-current'), 'step');

  // Focused native buttons must keep their own Space-key action.
  const focusedButton = new ElementStub();
  focusedButton.closest = () => focusedButton;
  documentListeners.keydown({
    key: ' ', target: focusedButton,
    preventDefault() { throw new Error('focused button keydown should not be hijacked'); }
  });
  assert.equal(window.location.hash, '#/2');

  documentListeners.keydown({key: 'End', preventDefault() {}, target: null});
  assert.equal(window.location.hash, '#/11');
  windowListeners.hashchange();
  assert.equal(buttons.next.disabled, true);
  assert.equal(elements['.deck-shell'].dataset.index, '11');

  documentListeners.keydown({key: 'Home', preventDefault() {}, target: null});
  windowListeners.hashchange();
  const stage = elements['.slide-stage'];
  stage.listeners.touchstart({touches:[{clientX:300,clientY:100}]});
  stage.listeners.touchend({changedTouches:[{clientX:140,clientY:104}]});
  assert.equal(window.location.hash, '#/2');
});

test('PL Survey contains accessible feature attribution and consistent eleven-slide navigation', () => {
  const survey = html.match(/<section class="slide slide-pl-survey"[\s\S]*?<\/section>/)?.[0];
  assert.ok(survey);
  assert.match(survey, /PL <span class="gradient-text">Survey<\/span>/);
  assert.match(survey, /<table class="pl-survey-table" aria-labelledby="slide-11-title">/);
  assert.equal([...survey.matchAll(/scope="col"/g)].length, 3);
  assert.equal([...survey.matchAll(/scope="row"/g)].length, 44);
  assert.match(survey, /<th scope="row">Return shorthand<\/th><td><code>\^ value;<\/code><\/td><td><a href="https:\/\/[^"]+">Smalltalk<\/a><\/td>/);
  assert.match(survey, /Erlang \/ OTP/);
  assert.match(survey, /Rust/);
  assert.match(survey, /specification targets/);
  for (const feature of ['Symbols', 'Lexical shadowing', 'Early-exit guards', 'Design by contract', 'Structural record types', 'Units of measure', 'Type-first declarations', 'Explicit host permissions', 'Freestanding library layers']) {
    assert.ok(survey.includes('<th scope="row">' + feature + '</th>'), 'Missing feature: ' + feature);
  }
  // Require each new concept to retain its specific primary-source attribution.
  for (const [feature, concept, source, url] of [
    [
      "Virtual actors",
      "Stable logical actor IDs; activation lifecycle",
      "Microsoft Orleans",
      "https://learn.microsoft.com/en-us/dotnet/orleans/overview"
    ],
    [
      "Actor-local heaps &amp; stacks",
      "Per-actor memory and execution frames",
      "Erlang / BEAM",
      "https://www.erlang.org/docs/26/efficiency_guide/processes.html"
    ],
    [
      "Compile-time borrow checking",
      "Shared / exclusive loans; lifetime and escape checks",
      "Rust",
      "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html"
    ],
    [
      "Budgeted actor scheduling",
      "Reduction and time budgets; cooperative checkpoints",
      "Erlang / BEAM",
      "https://www.erlang.org/docs/26/man/erlang.html"
    ],
    [
      "Compressed references",
      "32-bit actor-arena offsets on supported targets",
      "Java / HotSpot compressed oops",
      "https://docs.oracle.com/en/java/javase/15/vm/java-hotspot-virtual-machine-performance-enhancements.html"
    ],
    [
      "Structured concurrency",
      "Owned child tasks; cancellation and cleanup scopes",
      "Kotlin coroutines",
      "https://kotlinlang.org/docs/coroutines-basics.html"
    ],
    [
      "Safe message transfer",
      "Sendable data and checked ownership transfer",
      "Rust Send / Sync (parallel)",
      "https://doc.rust-lang.org/book/ch16-04-extensible-concurrency-sync-and-send.html"
    ]
  ]) {
    assert.ok(survey.includes(`<tr><th scope="row">${feature}</th><td>${concept}</td><td><a href="${url}">${source}</a></td></tr>`), feature);
  }
  assert.ok(survey.includes('<tr><th scope="row">Durable actors &amp; execution</th><td>Typed snapshots, recovery, generation fencing; replay, durable timers and retries as design goals</td><td><a href="https://developers.cloudflare.com/durable-objects/concepts/what-are-durable-objects/">Cloudflare Durable Objects</a> · <a href="https://docs.temporal.io/durable-execution">Temporal</a> (platforms)</td></tr>'), 'Durable actors must credit both platforms and distinguish durable execution goals');
  assert.match(survey, /Temporal-style durable execution are explicit influences/);
  assert.match(survey, /runtime platforms rather than only languages/);
  for (const row of [
  "<tr><th scope=\"row\">Live code upgrades</th><td>Actor hot-loading; quiescence, migration and rollback targets</td><td><a href=\"https://www.erlang.org/doc/system/release_handling.html\">Erlang / OTP</a> · <a href=\"https://docs.oracle.com/en/java/javase/26/docs/specs/jvmti.html\">JVM HotSwap (limited)</a></td></tr>",
  "<tr><th scope=\"row\">Actor behavior hot-swapping</th><td>Replace message handling at safe actor-turn boundaries (design precedent)</td><td><a href=\"https://doc.akka.io/libraries/akka-core/current/actors.html\">Akka</a></td></tr>",
  "<tr><th scope=\"row\">Versioned hot deployments</th><td>Coexisting generations and compatible routing; distinct from in-place code replacement</td><td><a href=\"https://learn.microsoft.com/en-us/dotnet/orleans/grains/grain-versioning/deploying-new-versions-of-grains\">Orleans</a> · <a href=\"https://docs.temporal.io/best-practices/worker\">Temporal</a></td></tr>",
  "<tr><th scope=\"row\">TenantVMs</th><td>In-process guest VM isolation, separate memory domains and per-tenant resource budgets (design targets)</td><td><a href=\"https://www.graalvm.org/dev/security-guide/sandboxing/\">GraalVM isolates</a> · <a href=\"https://developers.cloudflare.com/workers/reference/security-model/\">V8 / Cloudflare Workers</a> · <a href=\"https://docs.wasmtime.dev/security.html\">WebAssembly / Wasmtime</a></td></tr>",
  "<tr><th scope=\"row\">Isolated guest capabilities</th><td>Explicit host grants and message-mediated domains; isolation is not a security certification</td><td><a href=\"https://github.com/WebAssembly/WASI/blob/main/docs/Capabilities.md\">WASI</a> · <a href=\"https://api.dart.dev/dart-isolate/\">Dart isolates (memory model)</a></td></tr>"
]) assert.ok(survey.includes(row), 'Missing exact upgrade or TenantVM attribution');
  for (const [feature, concept, source, url] of [
    [
      "Generic lifetime parameters",
      "Explicit lifetime relations, outlives constraints and higher-ranked callbacks (target)",
      "Rust",
      "https://doc.rust-lang.org/reference/items/generics.html"
    ],
    [
      "Reference capabilities",
      "Statically restricted aliases and actor-owned memory; separate from tenant sandboxing",
      "Pony",
      "https://tutorial.ponylang.org/capabilities/reference-capabilities.html"
    ],
    [
      "AOT escape analysis",
      "Analyze classes, structs and closures; eliminate allocations when safe (target)",
      "Java / HotSpot (optimization precedent)",
      "https://docs.oracle.com/en/java/javase/15/vm/java-hotspot-virtual-machine-performance-enhancements.html"
    ],
    [
      "Copy elision",
      "Construct results in their final storage where semantics permit (target)",
      "C++",
      "https://en.cppreference.com/cpp/language/copy_elision"
    ],
    [
      "Closure capture and escape",
      "Non-escaping versus retained captures; stack, inline, continuation or actor heap placement (target)",
      "Swift (escape distinction)",
      "https://docs.swift.org/latest/documentation/the-swift-programming-language/closures/"
    ],
    [
      "First-class pattern descriptors",
      "Typed Pattern values and reusable match arms (target)",
      "F# active patterns (related precedent)",
      "https://learn.microsoft.com/en-us/dotnet/fsharp/language-reference/active-patterns"
    ],
    [
      "Comparison protocols",
      "Nominal Ord / PartialOrd; checked ordering without general operator overloading (proposal)",
      "Rust",
      "https://doc.rust-lang.org/std/cmp/"
    ],
    [
      "Expression debug macro",
      "Ownership-aware, once-evaluated dbg expression and source location (proposal)",
      "Rust dbg!",
      "https://doc.rust-lang.org/std/macro.dbg.html"
    ],
    [
      "Compile-time evaluation",
      "Resolve comptime, macros and generic specialization before native lowering (target)",
      "Zig (comptime precedent)",
      "https://ziglang.org/documentation/0.12.1/#comptime"
    ],
    [
      "Transactional state",
      "Ref / TRef and retryable STM with checked effects (target)",
      "Scala / ZIO",
      "https://zio.dev/reference/stm/tref/"
    ],
    [
      "Reactive streams",
      "Observable, Stream, Channel and Task interoperation; cancellation and backpressure targets",
      "ReactiveX",
      "https://reactivex.io/documentation/observable.html"
    ],
    [
      "Typed AI functions",
      "Typed LLM inputs and structured output contracts (research target)",
      "BAML",
      "https://docs.boundaryml.com/"
    ],
    [
      "Machine-checked contracts",
      "Proof obligations and refinement checks; no blanket program-correctness claim",
      "Dafny (verification precedent)",
      "https://dafny.org/dafny/DafnyRef/DafnyRef.html"
    ]
  ]) {
    assert.ok(survey.includes(`<tr><th scope="row">${feature}</th><td>${concept}</td><td><a href="${url}">${source}</a></td></tr>`), feature);
  }
  assert.match(survey, /all 44 features/);
  assert.match(css, /\.deck-shell\[data-index="11"\] \.slide-stage \{ aspect-ratio: auto; \}/);
  assert.match(css, /\.pl-survey-table thead \{ display: table-header-group; \}/);
  assert.match(css, /\.pl-survey-table tr \{ break-inside: avoid; \}/);
  assert.match(survey, /not a certified sandbox/);
  assert.match(survey, /not claims of backend availability/);
  assert.match(survey, /actor hot-loading/);
  assert.match(survey, /set a &lt;- b;/);
  assert.equal(new Set([...survey.matchAll(/<th scope="row">([^<]+)<\/th>/g)].map(x => x[1])).size, 44);
  assert.match(survey, /https:\/\/github\.com\/atto-lang\/atto-spec/);
  assert.match(html, /aria-valuemax="11"/);
  assert.match(html, /01 <span>\/ 11<\/span>/);
  const jumps = [...html.matchAll(/href="#\/(\d+)"/g)].map(x => Number(x[1]));
  assert.deepEqual(jumps, Array.from({length:11}, (_,i) => i+1));
  const progress = [...css.matchAll(/data-index="(\d+)"\] \.progress-fill \{ width: ([\d.]+)%; \}/g)];
  assert.equal(progress.length, 11);
  for (const [_, index, width] of progress) assert.ok(Math.abs(Number(width) - Number(index)*100/11) < 0.001);
});

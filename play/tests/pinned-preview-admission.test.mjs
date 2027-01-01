// Exhaustive admission and execution gate for the *published*, SHA-pinned Rust-built Wasm
// compiler. Preview picker controls must never be mistaken for guest execution.
// This is not a test of an unpublished Rust branch, and it does not certify
// Oreslang Java/LLVM parity or a candidate browser release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createCompiler } from '../src/compiler.js';
import { createActorHost } from '../src/actor-host.js';
import { actorNames, guestImports, usesStateLeases } from '../src/guest.js';
import { createStateRuntime } from '../src/state-runtime.js';
import { createOresVM, taskGuestAbi } from '../src/ores-vm.js';
import { createVirtualClock } from '../src/ores-reactor.js';
import { MAX_COMPILER_BYTES } from '../../.github/scripts/package-playground.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const profile = JSON.parse(await read('example-backend-profile.json'));
const recovery = 'pub fnc main(): int { return 42; }';

test('browser compiler documentation matches exact pinned Rust/Wasm receipt', async () => {
  const [receipt, humanReceipt, compilerBytes] = await Promise.all([
    read('public/atto_compiler.receipt.json').then(JSON.parse),
    read('BUILD_RECEIPT.md'),
    readFile(new URL('public/atto_compiler.wasm', root))
  ]);
  for (const expected of [
    receipt.source_repository,
    receipt.source_head,
    receipt.source_tree,
    receipt.toolchain,
    receipt.target,
    receipt.compiler_sha256,
    String(receipt.compiler_bytes)
  ]) {
    assert.ok(humanReceipt.includes(expected),
      'out-of-date BUILD_RECEIPT.md; missing pinned compiler provenance: ' + expected);
  }
  assert.equal(compilerBytes.byteLength, receipt.compiler_bytes);
  assert.equal(createHash('sha256').update(compilerBytes).digest('hex'), receipt.compiler_sha256);
  assert.match(humanReceipt, /not a compiler release approval/i);
});

test('every published language preview reaches the pinned compiler and never fabricates a guest', async t => {
  const [receipt, binary, html, app, release, names] = await Promise.all([
    read('public/atto_compiler.receipt.json').then(JSON.parse),
    readFile(new URL('public/atto_compiler.wasm', root)),
    read('index.html'),
    read('src/app.js'),
    read('../.github/scripts/package-playground.mjs'),
    readdir(new URL('examples/preview/', root))
  ]);
  assert.equal(receipt.source_repository, 'atto-lang/atto-source.rs');
  assert.match(receipt.source_head, /^[a-f0-9]{40}$/);
  assert.equal(binary.length, receipt.compiler_bytes);
  assert.equal(createHash('sha256').update(binary).digest('hex'), receipt.compiler_sha256);
  const previewNames = names.filter(name => name.endsWith('.atto'))
    .map(name => name.slice(0, -5)).sort();
  const menu = [...html.matchAll(/<option value="preview\/([a-z0-9-]+)"/g)]
    .map(match => match[1]).sort();
  const declared = app.match(/const PREVIEW_EXAMPLES = new Set\((\[[^\n]+\])\)/);
  assert.ok(declared, 'missing explicit preview guard');
  const guarded = JSON.parse(declared[1]).map(name => name.replace(/^preview\//, '')).sort();
  assert.deepEqual(menu, previewNames, 'each preview file must be shown in picker');
  assert.deepEqual(guarded, previewNames, 'every published preview is registered');
  assert.match(html, /id="compile"/);
  assert.match(html, /id="run"/);
  assert.match(app, /compileButton\.disabled = controlsDisabled/);
  assert.match(app, /runButton\.disabled = controlsDisabled/);
  assert.doesNotMatch(app, /runButton\.disabled = controlsDisabled \|\| preview/);
  assert.equal(previewNames.length > 0, true, 'empty preview catalog is not verification');
  const compiler = await createCompiler(binary);
  // Exactly the previews with an exec oracle may emit a guest; each must then
  // print the exact stdout and return the exact value. Every other preview
  // must still be rejected with a positioned diagnostic and no artifact.
  const oracle = new Map(profile.preview.filter(x => x.expect === 'exec').map(x => [x.name, x]));
  assert.equal(oracle.size, 64, 'executable preview count changed: update the oracle deliberately');
  for (const name of previewNames) {
    await t.test(name, async () => {
      const path = 'examples/preview/' + name + '.atto';
      const source = await read(path);
      assert.ok(release.includes("'"+path+"'"), 'not in protected release allowlist');
      const result = compiler.compile(source);
      const expected = oracle.get(name);
      if (expected) {
        assert.equal(result.ok, true, name + ': ' + JSON.stringify(result.diagnostics));
        assert.ok(WebAssembly.validate(result.wasm));
        assert.deepEqual(compiler.compile(source).wasm, result.wasm, name + ': deterministic compile');
        const guestModule = await WebAssembly.compile(result.wasm);
        const output = { text: '', truncated: false };
        const state = usesStateLeases(guestModule) ? createStateRuntime() : null;
        const names = actorNames(guestModule);
        const actors = names.length ? createActorHost({ module: guestModule, names, out: output }) : null;
        const { imports, bind } = guestImports(guestModule, output, actors, null, { state });
        const instance = await WebAssembly.instantiate(guestModule, imports);
        bind(instance);
        // atto.task.v1 guests run on the OresVM (virtual clock: deterministic).
        const value = taskGuestAbi(guestModule)
          ? (await createOresVM({ instance, clock: createVirtualClock() }).run()).value
          : instance.exports.main();
        assert.equal(String(value), expected.return, name + ': return value');
        state?.complete();
        if (actors) {
          try {
            assert.equal(actors.count, name === 'actor-isolation' ? 2 : 1, name);
            assert.equal(await actors.drain(), null, name);
          } finally {
            actors.close();
          }
        }
        assert.equal(output.text, expected.stdout, name + ': stdout');
        assert.equal(output.truncated, false);
        return;
      }
      assert.equal(result.ok, false,
        name + ' unexpectedly emitted a guest with pinned compiler ' + receipt.source_head +
        '; add an exec oracle with exact stdout/return to example-backend-profile.json');
      assert.equal(Object.hasOwn(result, 'wasm'), false,
        name + ' must not expose executable guest bytes on rejection');
      assert.match(result.diagnostics?.[0]?.message ?? '', /^E_[A-Z0-9_]+:/,
        name + ' must return a structured language diagnostic');
      assert.ok(result.diagnostics[0].line >= 1 && result.diagnostics[0].column >= 1,
        name + ' must return an actionable source position');
      // Compiler rejection must not poison the next guest or retain prior output.
      const valid = compiler.compile(recovery);
      assert.equal(valid.ok, true, name + ' prevented a subsequent valid compilation');
      assert.ok(valid.wasm instanceof Uint8Array && WebAssembly.validate(valid.wasm));
    });
  }
});

test('all language-code fences in public whitepapers are classified and the runnable one executes', async () => {
  const docs = (await readdir(new URL('../whitepapers/', root)))
    .filter(name => name.endsWith('.md')).sort();
  const snippets = [];
  for (const name of docs) {
    const markdown = await read('../whitepapers/' + name);
    for (const match of markdown.matchAll(/^```atto(?:[ \t]+[^\n]*)?\n([\s\S]*?)^```[ \t]*$/gm)) {
      snippets.push({ path: name, source: match[1].trim() });
    }
  }
  // Newly added whitepaper source must receive an explicit executable or
  // preview-only admission contract instead of silently becoming a claim.
  const previewPath = '70-par-inspired-actor-protocols.md';
  const actorPath = '71-actor-boundary-law.md';
  assert.deepEqual(snippets.map(x => x.path),
    ['01-language-design.md', previewPath, previewPath, actorPath, actorPath, actorPath]);
  // These are explicitly non-runnable design examples, pinned by content.
  // A future compiler that accepts them requires a deliberate new contract.
  assert.deepEqual(snippets.slice(1).map(x => x.source), [
  "define protocol FileSession\n    sends OpenFile, ReadFile, CloseFile\n    receives OpenResult, ReadResult, CloseResult\nas\n    initial Unopened\n\n    state Unopened as\n        on OpenFile -> Opened replies OpenResult\n    end\n\n    state Opened as\n        on ReadFile -> Opened replies ReadResult\n        on CloseFile -> Closed replies CloseResult\n    end\n\n    state Closed as\n        terminal\n    end\nend",
  "// Illustrative static source, not a verified guest fixture.\nval unopened = await spawn FileServer()\nval opening = unopened.call(OpenFile(path))\nval (result, opened) = await opening?\nval reading = opened.call(ReadFile())\nval (data, still_opened) = await reading?\nval closing = still_opened.call(CloseFile())\nval (closed_result, closed) = await closing?\nclosed.complete_protocol()",
  "define actor Account as\n  state {\n    let int balance: 100\n  }\n\n  receive(ActorMail<Withdraw> message) -> void ::\n    val amount = message.value.amount\n    val seen = self.handle_state(critical-read |s| -> s.balance)\n\n    await record_audit(amount)      // another receive can run here\n\n    self.handle_state(critical-write |s| -> {\n      if seen >= amount {\n        s.balance = seen - amount   // wrong: seen may be out of date\n      }\n    })\n  end\nend",
  "self.handle_state(critical-write |s| -> {\n  if s.balance >= amount {\n    s.balance = s.balance - amount\n  }\n})",
  "define serial actor Account as\n  invariant balance >= 0          // illustrative, not implemented\n\n  state {\n    let int balance: 0\n  }\n\n  receive(ActorMail<Withdraw> message) -> void ::\n    val amount = message.value.amount\n    self.handle_state(critical-write |s| -> {\n      if s.balance >= amount {\n        s.balance = s.balance - amount\n      }\n    })\n  end\nend"
]);
  assert.deepEqual(snippets[0].source, [
    'pub fnc main(): int {',
    '  val answer = 6 * 7;',
    '  stdio.println(answer);',
    '  return answer;',
    '}'
  ].join('\n'));
  const compiler = await createCompiler(await readFile(new URL('public/atto_compiler.wasm', root)));
  for (const preview of snippets.slice(1)) {
    const denied = compiler.compile(preview.source);
    assert.equal(denied.ok, false, 'unqualified whitepaper preview emitted a guest');
    assert.equal(Object.hasOwn(denied, 'wasm'), false);
    assert.match(denied.diagnostics?.[0]?.message ?? '', /^E_[A-Z0-9_]+:/);
    assert.ok(denied.diagnostics[0].line >= 1 && denied.diagnostics[0].column >= 1);
  }
  // A preview denial must not poison the original executable example.
  const result = compiler.compile(snippets[0].source);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  assert.ok(WebAssembly.validate(result.wasm));
  const guestModule = await WebAssembly.compile(result.wasm);
  const output = { text: '', truncated: false };
  const { imports, bind } = guestImports(guestModule, output);
  const instance = await WebAssembly.instantiate(guestModule, imports);
  bind(instance);
  assert.equal(instance.exports.main(), 42n);
  assert.equal(output.text, '42\n');
  assert.equal(output.truncated, false);
});

test('homepage AttoLang source card is real compiled guest Wasm, not decorative code', async () => {
  const html = await read('../index.html');
  const blocks = [...html.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)];
  assert.equal(blocks.length, 1, 'new homepage code card requires an explicit executable contract');
  const source = blocks[0][1].trim();
  assert.equal(source, [
    'pub fnc main(): int {',
    '  val x: int = 6;',
    '  return x * 7;',
    '}'
  ].join('\n'));
  const compiler = await createCompiler(await readFile(new URL('public/atto_compiler.wasm', root)));
  const result = compiler.compile(source);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  assert.ok(WebAssembly.validate(result.wasm));
  const guestModule = await WebAssembly.compile(result.wasm);
  const output = { text: '', truncated: false };
  const { imports, bind } = guestImports(guestModule, output);
  const instance = await WebAssembly.instantiate(guestModule, imports);
  bind(instance);
  assert.equal(instance.exports.main(), 42n);
  assert.equal(output.text, '');
  assert.equal(output.truncated, false);
});

test('opt-z bitwise browser compiler produces guest 188 and fails closed on invalid integers and types', async () => {
  const [source, wasm, receipt] = await Promise.all([
    read('examples/preview/bitwise.atto'),
    readFile(new URL('public/atto_compiler.wasm', root)),
    read('public/atto_compiler.receipt.json').then(JSON.parse)
  ]);
  assert.equal(receipt.source_tree, '48ae8d2b22184e41fb709955f6ce860524aa789d');
  assert.equal(receipt.compiler_sha256, 'eefe7eb262cce5cbc855651e30ff475d84036dbee23b2afe11b104c62019940c');
  assert.ok(wasm.byteLength <= MAX_COMPILER_BYTES, 'pinned public compiler release size limit');
  assert.match(source, /0b101100/);
  assert.match(source, />>>/);
  const compiler = await createCompiler(wasm);
  const guest = compiler.compile(source);
  assert.equal(guest.ok, true, JSON.stringify(guest.diagnostics));
  assert.ok(WebAssembly.validate(guest.wasm));
  const module = await WebAssembly.compile(guest.wasm);
  assert.deepEqual(WebAssembly.Module.imports(module), [], 'bitwise guest must be import-free');
  const instance = await WebAssembly.instantiate(module, {});
  assert.equal(instance.exports.main(), 188n);
  assert.equal(instance.exports.panic_code.value, 0);
  const rejected = [
    ['pub fnc main(): int { return 0b2; }', 'E_INTEGER_LITERAL'],
    ['pub fnc main(): int { return 0b; }', 'E_INTEGER_LITERAL'],
    // A single infix caret is now rejected outright in favour of ^^ (XOR).
    ['pub fnc main(): int { return 1 ^ true; }', 'E_UNSUPPORTED'],
    ['pub fnc main(): int { val x: int = 12; x |= 1; return x; }', 'E_IMMUTABLE']
  ];
  for (const [bad, code] of rejected) {
    const value = compiler.compile(bad);
    assert.equal(value.ok, false, 'invalid source was accepted');
    assert.equal(Object.hasOwn(value, 'wasm'), false, 'rejected source emitted guest bytes');
    assert.match(value.diagnostics?.[0]?.message ?? '', new RegExp('^' + code + ':'));
  }
  assert.equal(compiler.compile(source).ok, true, 'error must not poison compiler');
});

// Negative counterparts from the pinned Rust compiler fixture suite.
test('four added guest previews reject invalid counterpart programs', async () => {
  const compiler = await createCompiler(await readFile(new URL('public/atto_compiler.wasm', root)));
  const cases = [
  {
    "name": "caret-return-guest",
    "code": "E_SYNTAX",
    "source": "pub fnc main(): int { ^^ 6; }"
  },
  {
    "name": "result-guard-guest",
    "code": "E_TYPE",
    "source": "fnc option(): Option<int> { return Some(4); }\npub fnc main(): int {\n  match option() over\n    on Some(n) when n + 1 -> { return n; }\n    on Some(n) -> { return n; }\n    on None -> { return 0; }\n  end\n}"
  },
  {
    "name": "nested-option-result-guest",
    "code": "E_TYPE",
    "source": "fnc nested(): Option<Result<int,string>> { return Some(Ok(\"wrong\")); }\npub fnc main(): int { return 0; }"
  },
  {
    "name": "borrow-nll-copy-guest",
    "code": "E_BORROW",
    "source": "define class Person as\n  pub let string name = \"Alice\";\n  pub let int age = 30;\nend\npub fnc main(): int {\n  let person = new Person();\n  val name_view = borrow! person.name;\n  person.name = \"Bob\";\n  if true do\n    stdio.println(name_view);\n  fi\n  return person.age;\n}"
  }
];
  for (const {name, code, source} of cases) {
    const result = compiler.compile(source);
    assert.equal(result.ok, false, name);
    assert.equal(Object.hasOwn(result, 'wasm'), false, name);
    assert.ok(result.diagnostics?.[0]?.message.startsWith(code + ':'), name + ': ' + JSON.stringify(result.diagnostics));
    assert.ok(result.diagnostics[0].line >= 1 && result.diagnostics[0].column >= 1, name);
    const valid = compiler.compile(await read('examples/preview/' + name + '.atto'));
    assert.equal(valid.ok, true, name + ': recovery');
    assert.ok(WebAssembly.validate(valid.wasm), name);
  }
});

test('ownership, return query and upload examples reject invalid edits in both editors', async () => {
  const compiler = await createCompiler(await readFile(new URL('public/atto_compiler.wasm', root)));
  for (const [name, before, after, code] of [
    ['typed-actor-messaging', 'thermometer.send(0)', 'thermometer.send(true)', 'E_TYPE'],
    ['typed-actor-messaging', 'Thermometer receives int', 'Thermometer receives bool', 'E_ACTOR_RECEIVES'],
    ['typed-actor-messaging', 'sends never as', 'sends void as', 'E_ACTOR_SEND_CONTRACT'],
    ['typed-actor-messaging', 'sends never as', 'sends never sends int as', 'E_ACTOR_CONTRACT'],
    ['typed-messages', 'light.send(true)', 'light.send(1)', 'E_TYPE'],
    ['actor-isolation', 'left.send(1)', 'left.send(false)', 'E_TYPE'],
    ['ownership', 'return dispatched.items', 'return parcel.items', 'E_MOVED'],
    ['binary-data', 'u32_lane1(header)', 'u32_lane1(false)', 'E_TYPE'],
    ['error-propagation', 'digit(ones)?', 'digit(false)?', 'E_TYPE'],
    ['typeof-operator', 'typeof value', 'typeof missing', 'E_TYPE_QUERY_UNBOUND'],
    ['ownership-bang-operators', 'moved.name', 'profile.name', 'E_MOVED'],
    ['freeze-share', 'freeze! take! port', 'freeze! config', 'E_FREEZE_PROOF'],
    ['copy-deep-copy', 'copy!! original', 'borrow! original', 'E_BORROW'],
    ['core-alloc-stdlib', 'can_fit_bytes(48, size', 'can_fit_bytes(true, size', 'E_TYPE']
  ]) {
    const source = await read('examples/preview/' + name + '.atto');
    const invalid = source.replace(before, after);
    assert.notEqual(invalid, source, name);
    for (const compile of [s => compiler.compile(s), s => compiler.compileProject([['main.atto', s]])]) {
      const rejected = compile(invalid);
      assert.equal(rejected.ok, false, name);
      assert.equal(Object.hasOwn(rejected, 'wasm'), false, name);
      assert.ok(rejected.diagnostics[0].message.startsWith(code + ':'), name);
      assert.ok(WebAssembly.validate(compile(source).wasm), name);
    }
  }
});

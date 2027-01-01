import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createCompiler } from '../src/compiler.js';
import { guestImports } from '../src/guest.js';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const catalog = JSON.parse(await read('pattern-catalog.json'));
const entries = catalog.groups.flatMap(g => g.patterns);
test('all 23 GoF and extended teaching examples are selectable and explicitly packaged', async () => {
  assert.equal(catalog.status, 'unverified');
  assert.equal(catalog.groups.slice(0,3).flatMap(g=>g.patterns).filter(e=>!['command-interface','observer-subject','visitor-multi-element'].includes(e.id)).length, 23);
  assert.equal(entries.length, 68);
  assert.equal(catalog.baseline.must_execute.length, 44);
  assert.equal(new Set(catalog.baseline.must_execute).size, 44);
  assert.ok(catalog.baseline.must_execute.every(id => entries.some(e=>e.id===id)));
  assert.equal(catalog.baseline.source_commit, '3fc2e500bfa8fd6ef0a9ef316a4eb4d4a8e76428');
  assert.equal(catalog.baseline.workflow_run, 46537770066);
  const ids = entries.map(e=>e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual((await readdir(new URL('examples/patterns/', root))).sort(), ids.map(id=>id+'.atto').sort());
  const [html, app, release] = await Promise.all([read('index.html'), read('src/app.js'), read('../.github/scripts/package-playground.mjs')]);
  const declared = app.match(/const PATTERN_EXAMPLES = new Set\((\[[^\n]+\])\)/);
  assert.ok(declared);
  assert.deepEqual(JSON.parse(declared[1]), ids.map(id=>'patterns/'+id));
  assert.deepEqual([...html.matchAll(/<option value="patterns\/([a-z0-9-]+)"/g)].map(m=>m[1]),ids);
  const executable = JSON.parse(app.match(/const EXECUTABLE_PREVIEWS = new Set\((\[[^\n]+\])\)/)[1]);
  for (const entry of entries) {
    assert.match(entry.id, /^[a-z0-9-]+$/);
    assert.ok(!executable.includes('patterns/'+entry.id));
    const path = 'examples/patterns/'+entry.id+'.atto';
    assert.equal(release.split("'"+path+"'").length-1,1);
    const source = await read(path);
    assert.ok(source.startsWith('// DESIGN PATTERN — pinned browser guest'), entry.id);
    assert.match(source, /(?:pub )?fnc main\(\)\s*(?::|->)\s*int/);
    assert.ok(source.includes(entry.description));
  }
  assert.match(app, /PATTERN_EXAMPLES\.has\(selector\.value\)/);
  assert.match(app, /const verifiedExample = EXECUTABLE_PREVIEWS\.has\(linkedExample\)/);
});
// Preserve the failing qualification gate independently of guest diagnostics.
// A stale historical baseline must not suppress all 68 actual guest checks.
test('compiler baseline must be independently requalified after a digest change', async () => {
  const receipt = JSON.parse(await read('public/atto_compiler.receipt.json'));
  const q = catalog.requalification;
  assert.equal(q.source_commit, 'ad6430243a3bf0cc9913515ff64bbc555d5c9b91');
  assert.equal(q.workflow_run, 53059924188);
  assert.equal(q.workflow_job, 164302167357);
  assert.equal(receipt.compiler_sha256, q.compiler_sha256, 'requalify the baseline when changing compiler');
  assert.equal(q.must_execute.length,48);
  assert.equal(q.structured_rejections.length,20);
  assert.ok(catalog.baseline.must_execute.every(id=>q.must_execute.includes(id)), 'historical executed floor must not regress');
  assert.deepEqual([...q.must_execute,...q.structured_rejections].sort(), entries.map(e=>e.id).sort());
});
test('try every pattern with the real pinned compiler; check accepted guests and report rejections', async t => {
  const binary = await readFile(new URL('public/atto_compiler.wasm', root));
  const receipt = JSON.parse(await read('public/atto_compiler.receipt.json'));
  assert.equal(createHash('sha256').update(binary).digest('hex'), receipt.compiler_sha256);
  const compiler = await createCompiler(binary);
  for (const entry of entries) {
    await t.test(entry.id, async sub => {
      const source = await read('examples/patterns/'+entry.id+'.atto');
      const result = compiler.compile(source);
      if (!result.ok) {
        assert.ok(!catalog.browser_repairs.includes(entry.id) && !catalog.baseline.must_execute.includes(entry.id) && !catalog.requalification.must_execute.includes(entry.id), 'previously executed guest regressed: '+entry.id);
        assert.equal(Object.hasOwn(result,'wasm'),false);
        assert.match(result.diagnostics?.[0]?.message ?? '', /^E_[A-Z0-9_]+:/);
        assert.ok(result.diagnostics[0].line >= 1 && result.diagnostics[0].column >= 1);
        assert.ok(compiler.compile('pub fnc main(): int { return 42; }').ok, 'compiler must recover after rejection');
        sub.diagnostic('NOT_QUALIFIED: '+result.diagnostics[0].message);
        return;
      }
      assert.ok(WebAssembly.validate(result.wasm));
      assert.deepEqual(compiler.compile(source).wasm,result.wasm,'deterministic guest bytes');
      const module = await WebAssembly.compile(result.wasm);
      const output = {text:'',truncated:false};
      const {imports,bind} = guestImports(module,output);
      const instance = await WebAssembly.instantiate(module,imports);
      bind(instance);
      assert.equal(String(instance.exports.main()),String(entry.expected));
      assert.equal(output.text,entry.stdout);
      assert.equal(output.truncated,false);
      sub.diagnostic('EXECUTED_GUEST: '+entry.expected);
    });
  }
});

// Exact candidate corpus for native/backend comparison: deliberately no pass claim.
test('pattern parity ledger binds all exact source blobs and rejects unsupported backend claims', async () => {
  const ledger = catalog.parity_candidates;
  assert.equal(ledger.schema, 'atto.play.pattern-parity-candidates.v1');
  const sha = /^[a-f0-9]{40}$/;
  assert.match(ledger.source_head, sha);
  assert.match(ledger.source_tree, sha);
  assert.deepEqual(ledger.backends.map(b=>b.id).sort(), ['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm']);
  for (const backend of ledger.backends) {
    assert.equal(backend.repository, backend.id === 'wasm' ? 'atto-lang/atto-runtime.wasm' : 'atto-lang/atto-source.'+backend.id);
    assert.match(backend.candidate_commit, sha);
    assert.match(backend.candidate_tree, sha);
    assert.equal(backend.status, 'NOT_VERIFIED_FOR_PATTERNS');
  }
  assert.deepEqual(ledger.cases.map(c=>c.id), entries.map(e=>e.id));
  for (const c of ledger.cases) {
    assert.equal(c.path, 'play/examples/patterns/'+c.id+'.atto');
    const bytes = await readFile(new URL('../'+c.path, root));
    const actual = createHash('sha1').update('blob '+bytes.length+String.fromCharCode(0)).update(bytes).digest('hex');
    assert.equal(actual, c.blob, c.id+': refresh candidate pin on source change');
  }
});

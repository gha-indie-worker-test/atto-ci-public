import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [backend, checkoutArg, head, tree, launcherArg, classpath] = process.argv.slice(2);
assert(
  ['java', 'rs', 'js'].includes(backend) && checkoutArg && launcherArg &&
  /^[0-9a-f]{40}$/.test(head) && /^[0-9a-f]{40}$/.test(tree) &&
  (backend !== 'java' || classpath),
  'usage: node scripts/run-leading-lambda-result-heads.mjs <java|rs|js> <checkout> <head> <tree> <java-binary|attoc-binary|compiler.mjs> [java-classpath]',
);

const checkout = resolve(checkoutArg);
const launcher = resolve(launcherArg);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const corpus = 'fixtures/leading-lambda-result-heads-v1';
const manifestBytes = readFileSync(join(root, corpus, 'manifest.json'));
const manifest = JSON.parse(manifestBytes);
assert.equal(manifest.schema, 'leading-lambda-result-heads-v1');

function execute(executable, args) {
  const result = spawnSync(executable, args, {
    cwd: checkout, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function git(...args) {
  const result = execute('git', args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function checkIdentity() {
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.equal(git('write-tree'), tree);
  assert.equal(git('status', '--porcelain'), '');
}

function blob(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}

checkIdentity();
const paths = new Map();
for (const fixture of manifest.fixtures) {
  assert.match(fixture.id, /^[a-z][a-z0-9-]*$/);
  assert.equal(fixture.path, corpus + '/' + fixture.id + '.atto');
  assert(!paths.has(fixture.id), fixture.id);
  const path = join(root, fixture.path);
  assert.equal(blob(readFileSync(path)), fixture.git_blob, fixture.id);
  paths.set(fixture.id, path);
}

let javaRows, compile;
if (backend === 'java') {
  const result = execute(launcher, [
    '--enable-native-access=ALL-UNNAMED', '-Dpolyglot.engine.WarnInterpreterOnly=false',
    '--class-path', classpath, join(root, 'scripts/LeadingLambdaJavaProbe.java'), ...paths.values(),
  ]);
  assert.equal(result.status, 0, result.stderr);
  javaRows = new Map(result.stdout.trim().split('\n').map(line => {
    const match = /^([a-z][a-z0-9-]*)\.atto (REJECT|RUN(?: (-?\d+)))$/.exec(line);
    assert(match, line);
    return [match[1], match[2] === 'REJECT' ? { outcome: 'reject' } :
      { outcome: 'run', exit: Number(match[3]) }];
  }));
  assert.equal(javaRows.size, paths.size);
}
if (backend === 'js') {
  assert.equal(launcher, join(checkout, 'src/compiler.mjs'));
  assert.match(git('ls-files', '--error-unmatch', 'src/compiler.mjs'), /^src\/compiler\.mjs$/);
  ({ compile } = await import(pathToFileURL(launcher)));
}

const scratch = mkdtempSync(join(tmpdir(), 'atto-leading-lambda-'));
try {
  const rows = [];
  for (const fixture of manifest.fixtures) {
    const path = paths.get(fixture.id);
    let observed;
    if (backend === 'java') {
      observed = javaRows.get(fixture.id);
      assert(observed, fixture.id);
    } else if (backend === 'rs') {
      const artifact = join(scratch, fixture.id + '.wasm');
      const result = execute(launcher, [path, '-o', artifact]);
      if (result.status === 1) {
        assert(!existsSync(artifact), fixture.id + ' published an artifact on rejection');
        const diagnostic = result.stderr.match(/\bE_[A-Z0-9_]+\b/)?.[0];
        assert(diagnostic, result.stderr);
        observed = { outcome: 'reject', diagnostic };
      } else {
        assert.equal(result.status, 0, result.stderr);
        const module = new WebAssembly.Module(readFileSync(artifact));
        assert.deepEqual(WebAssembly.Module.imports(module), [], fixture.id);
        const guest = new WebAssembly.Instance(module).exports;
        assert.equal(guest.panic_code.value, 0, fixture.id);
        observed = { outcome: 'run', exit: Number(guest.main()) };
      }
    } else {
      let code;
      try {
        code = compile(readFileSync(path, 'utf8'));
      } catch (error) {
        assert(error.name === 'CompileError' || error.name === 'IntConstLambdaError', error);
        observed = { outcome: 'reject', diagnostic: error.code ?? error.name };
      }
      if (!observed) {
        const module = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(code));
        observed = { outcome: 'run', exit: Number(module.main()) };
      }
    }
    const matches = fixture.expected.compile === 'reject'
      ? observed.outcome === 'reject'
      : observed.outcome === 'run' && observed.exit === fixture.expected.guest_exit;
    rows.push({ id: fixture.id, fixtureBlob: fixture.git_blob, ...observed, matches });
  }
  checkIdentity();
  console.log(JSON.stringify({
    backend, head, tree, manifestBlob: blob(manifestBytes),
    route: {java: 'JVM guest', rs: 'Rust-generated Wasm guest', js: 'generated Node ESM'}[backend],
    matches: rows.filter(row => row.matches).length, rows,
  }));
  if (rows.some(row => !row.matches)) process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

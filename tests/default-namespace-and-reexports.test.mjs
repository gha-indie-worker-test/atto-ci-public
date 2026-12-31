// Host-only reference model of the static rules; not compiler evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const registry = JSON.parse(read('conformance/default-namespace-and-reexports-v1.json'));
const spec = read('language/default-namespace-and-reexports-v1.md');
const ROOT = Symbol('package root');
const rank = { private: 0, internal: 0, 'pub[pkg]': 1, pub: 2 };
const KINDS = ['fnc', 'class', 'actor', 'enum', 'module', 'const', 'type', 'trait', 'interface'];
const fail = (code) => { throw Object.assign(new Error(code), { code }); };

function parseSpecs(text) {
  return text.split(',').map((part) => {
    const match = part.trim().match(/^([\w.]+)(?:\s+as\s+([\w.]+))?$/);
    assert.ok(match, `malformed selector: ${part}`);
    return { name: match[1], alias: match[2] };
  });
}

function parseImport(source, packageName) {
  const match = source.match(/^import\s+(?:(namespace|ns|fnc|class|module)\s+)?(.+?)\s+from\s+(pkg\s+)?(.+);$/);
  assert.ok(match, source);
  const [, kind, selectors, pkg, from] = match;
  const specs = parseSpecs(selectors);
  if (specs.some((s) => s.name === 'default')) {
    if (kind && kind !== 'namespace' && kind !== 'ns') fail('default-import-kind');
    if (specs.some((s) => s.name === 'default' && !s.alias)) fail('default-import-requires-alias');
    if (!pkg || from.slice(1, -1) !== packageName) fail('default-import-source');
  }
  return specs;
}

function parseFile(path, source) {
  const file = { path, header: null, decls: [], reexports: [] };
  for (const line of source.split('\n').filter(Boolean)) {
    let m;
    if ((m = line.match(/^use (?:namespace ([\w.]+)|(default|file) namespace);$/))) {
      file.header = m[1] ?? (m[2] === 'default' ? ROOT : 'file');
    } else if (line.startsWith('export ')) {
      m = line.match(/^export (pub(?:\[pkg\])?) (.+) from (pkg )?['"](.+)['"];$/);
      assert.ok(m, line);
      const [, vis, body, pkg, from] = m;
      if (body === '*') fail('reexport-star');
      const [first, ...rest] = body.split(' ');
      if (first === 'namespace' || first === 'ns') fail('reexport-namespace');
      if (!KINDS.includes(first)) fail('reexport-kind-required');
      if (pkg || !/^(\.\.?\/|\+)/.test(from)) fail('reexport-source');
      const target = from.startsWith('+') ? from.slice(1) : posix.join(posix.dirname(path), from);
      for (const s of parseSpecs(rest.join(' '))) {
        file.reexports.push({ vis, kind: first, name: s.name, as: s.alias ?? s.name, target });
      }
    } else {
      m = line.match(/^(?:(pub\[pkg\]|pub|internal) )?(fnc) (\w+)\(/);
      assert.ok(m, line);
      file.decls.push({ vis: m[1] ?? 'private', kind: m[2], name: m[3] });
    }
  }
  return file;
}

function buildPackage(pkg, packageName) {
  const files = new Map(Object.entries(pkg.files).map(([p, s]) => [p, parseFile(p, s)]));
  const rootName = packageName.split('.').at(-1).replaceAll('-', '_');
  const scopeOf = (file) => (file.header === rootName ? ROOT : file.header);
  const scopes = new Map([...files].map(([path, file]) => [path, scopeOf(file)]));

  const entry = pkg.namespaces.default;
  if (entry) {
    const scope = scopes.get(entry);
    if (scope !== null && scope !== ROOT) fail('default-entry-header-conflict');
    scopes.set(entry, ROOT);
  }

  // Resolve one published name of one file to its original declaration.
  const resolve = (path, name, active = new Set()) => {
    const key = `${path}#${name}`;
    if (active.has(key)) fail('reexport-cycle');
    const file = files.get(path) ?? fail('unresolved-export');
    const found = file.decls.filter((d) => d.name === name).map((d) => ({ ...d, id: key }));
    for (const r of file.reexports.filter((r) => r.as === name)) {
      const target = resolve(r.target, r.name, new Set([...active, key])) ?? fail('unresolved-export');
      if (target.kind !== r.kind) fail('export-kind-mismatch');
      if (rank[target.vis] < rank[r.vis]) fail('reexport-widens-visibility');
      found.push({ vis: r.vis, kind: r.kind, id: target.id });
    }
    if (new Set(found.map((x) => `${x.id} ${x.vis}`)).size > 1) fail('export-name-conflict');
    return found[0];
  };

  const surface = (scope) => {
    const members = new Map();
    for (const [path, file] of files) {
      if (scopes.get(path) !== scope) continue;
      for (const name of new Set([...file.decls.map((d) => d.name), ...file.reexports.map((r) => r.as)])) {
        const found = resolve(path, name);
        if (found.vis !== 'pub') continue;
        if (members.has(name) && members.get(name) !== found.id) fail('export-name-conflict');
        members.set(name, found.id);
      }
    }
    return members;
  };

  const published = new Map();
  if (entry) published.set('default', surface(ROOT));
  for (const name of Object.keys(pkg.namespaces)) {
    if (name !== 'default') published.set(name, surface(name));
  }
  for (const name of published.keys()) {
    if (name !== 'default' && published.get('default')?.has(name.split('.')[0])) fail('public-tree-collision');
  }
  return published;
}

function run(c) {
  const specs = parseImport(c.import, registry.packageName);
  const published = buildPackage(c.package, registry.packageName);
  const bindings = new Map();
  for (const s of specs) {
    const namespace = published.get(s.name);
    if (!namespace) fail(s.name === 'default' ? 'no-default-namespace' : 'unknown-namespace');
    bindings.set(s.alias ?? s.name, namespace);
  }
  if (!c.use) return undefined;
  const [binding, member] = c.use.split('.');
  return bindings.get(binding).get(member) ?? fail('unreachable-member');
}

test('registry is versioned, unique and marked as target-only', () => {
  assert.equal(registry.schemaVersion, 1);
  assert.equal(registry.status, 'target-not-backend-proof');
  assert.equal(new Set(registry.cases.map((c) => c.id)).size, registry.cases.length);
  assert.match(spec, /NOT_EXECUTED/);
});

for (const c of registry.cases) {
  test(`${c.expect}: ${c.id}`, () => {
    if (c.expect === 'accept') assert.equal(run(c), c.resolvesTo);
    else assert.throws(() => run(c), { code: c.diagnostic });
  });
}

test('amended documents agree with this contract', () => {
  const imports = read('language/static-imports-v2.md');
  assert.ok(imports.includes('"default", "as", qualified_name'));
  assert.ok(!imports.includes('allow a matching natural package basename'));
  for (const doc of ['static-imports-v2', 'package-manifests-and-namespace-scopes-v3', 'namespaced-exports-v1', 'declarative-exports']) {
    assert.ok(read(`language/${doc}.md`).includes('default-namespace-and-reexports-v1.md'), doc);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('static imports v2 documents namespace default, ns synonym, module kind and URL sources', () => {
  const spec = read('language/static-imports-v2.md');
  for (const phrase of [
    '`namespace` is the default import kind',
    '`ns` is an exact synonym for `namespace`',
    '`module` is not a namespace synonym',
    'import namespace demo from "+src/common";',
    'import demo from "+src/common";',
    'import ns demo from "+src/common";',
    'import module demo from "+src/common";',
    'import namespace services from "+src/services";',
    'import services from "+src/services";',
    'import ns services from "+src/services";',
    'import module services from "+src/services";',
    'import namespace stdio from std.io;',
    'import stdio from std.io;',
    'import ns stdio from std.io;',
    'import module stdio from std.io;',
    'import namespace demo from "https://github.com/demo/demo";',
    'import namespace services from "https://github.com/services1/services";',
    'import namespace myio from "https://github.com/my/io";',
    'import * as io from std.io;',
    'import * as p from pkg \'@org.project.package\';',
    'binds the entire public export view/tree of the resolved source under `x`',
    'nested namespaces are preserved, never flattened',
    'The quoted string is the canonical form for every file-path source',
    'the unquoted `+src/...` spelling is legacy compatibility only',
    'Import strings are static literals: `$` (including `$VAR` and `${VAR}`) is rejected in every import source',
    'no mainstream language import syntax interpolates environment variables',
  ]) assert.ok(spec.includes(phrase), phrase);
});

test('import kind normalization keeps module distinct from the namespace default', () => {
  const kind = keyword => keyword == null || keyword === 'namespace' || keyword === 'ns'
    ? 'namespace'
    : keyword;
  assert.equal(kind(undefined), 'namespace');
  assert.equal(kind('namespace'), 'namespace');
  assert.equal(kind('ns'), 'namespace');
  assert.equal(kind('module'), 'module');
  assert.notEqual(kind(undefined), kind('module'));
  assert.equal(kind('fnc'), 'fnc');
});

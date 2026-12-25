import test from 'node:test';
import assert from 'node:assert/strict';
import { importersOf, relativeSpec, renameInProject, resolveSpec } from '../create/project-paths.js';
import { checkRenamePath, readProject, serializeProject } from '../create/project-backup.js';

test('specifiers resolve relative, parent and project-root forms; others are ignored', () => {
  assert.equal(resolveSpec('main.atto', './math.atto'), 'math.atto');
  assert.equal(resolveSpec('src/app/main.atto', '../lib/x.atto'), 'src/lib/x.atto');
  assert.equal(resolveSpec('src/app/main.atto', '+lib/x.atto'), 'lib/x.atto');
  assert.equal(resolveSpec('main.atto', '../escape.atto'), null);
  for (const other of ['std.http', 'core.math', '@a/b/c', 'https://x.test/a.atto']) {
    assert.equal(resolveSpec('main.atto', other), null);
  }
  assert.equal(relativeSpec('main.atto', 'lib/x.atto'), './lib/x.atto');
  assert.equal(relativeSpec('lib/core/x.atto', 'util/z.atto'), '../../util/z.atto');
  assert.equal(relativeSpec('lib/a.atto', 'lib/b.atto'), './b.atto');
});

test('moving a file rewrites every import kind that targets it and its own outgoing imports', () => {
  const files = [
    ['main.atto', [
      'use namespace demo;',
      'import namespace math from "./math.atto";',
      'import\n  class [Point],\n  fnc one\nfrom \'./math.atto\';',
      'import module Lib as L from "./lib.atto";',
      'import namespace http from std.http;',
      'import fnc one from +math.atto;',
      'pub fnc main(): int { let s = "./math.atto"; return 42; }',
    ].join('\n')],
    ['math.atto', 'use namespace math;\nimport fnc z from "./util/z.atto";\npub fnc one(): int { return 1; }'],
    ['util/z.atto', 'use namespace z;\nimport fnc one from "../math.atto";\npub fnc z(): int { return 0; }'],
    ['lib.atto', 'export pub module Lib;\ndefine module Lib as pub fnc twice(int x): int { return x + x; } end'],
  ];
  const manifest = '[package]\nname = "demo"\n[namespaces]\nmath = "math.atto"\nmath2 = "math.atto.bak"\n';
  const r = renameInProject(files, manifest, 'math.atto', 'lib/core/math.atto');
  const by = Object.fromEntries(r.files);
  assert.deepEqual(r.files.map(([p]) => p), ['main.atto', 'lib/core/math.atto', 'util/z.atto', 'lib.atto']);
  assert.match(by['main.atto'], /import namespace math from "\.\/lib\/core\/math\.atto";/);
  assert.match(by['main.atto'], /fnc one\nfrom '\.\/lib\/core\/math\.atto';/);
  assert.match(by['main.atto'], /import fnc one from \+lib\/core\/math\.atto;/);
  assert.match(by['main.atto'], /from "\.\/lib\.atto"/, 'unrelated import is unchanged');
  assert.match(by['main.atto'], /from std\.http;/, 'builtin source is unchanged');
  assert.match(by['main.atto'], /let s = "\.\/math\.atto";/, 'string literals outside imports are unchanged');
  assert.match(by['lib/core/math.atto'], /from "\.\.\/\.\.\/util\/z\.atto"/, 'moved file keeps its outgoing target');
  assert.match(by['util/z.atto'], /from "\.\.\/lib\/core\/math\.atto"/);
  assert.equal(r.updatedFiles, 3);
  assert.equal(r.manifest, manifest.replace('"math.atto"\n', '"lib/core/math.atto"\n'));
  assert.ok(r.manifestUpdated);
  assert.deepEqual(importersOf(r.files, 'lib/core/math.atto'), ['main.atto', 'util/z.atto']);
  assert.deepEqual(importersOf(r.files, 'lib.atto'), ['main.atto']);
  // Renaming back restores the original project exactly.
  const back = renameInProject(r.files, r.manifest, 'lib/core/math.atto', 'math.atto');
  assert.deepEqual(back.files, files);
  assert.equal(back.manifest, manifest);
});

test('rename path checks reject collisions but allow the file\'s own folder', () => {
  const paths = ['main.atto', 'math.atto', 'lib/x.atto'];
  assert.doesNotThrow(() => checkRenamePath('src/math.atto', paths, 'math.atto'));
  assert.doesNotThrow(() => checkRenamePath('lib/y.atto', paths, 'lib/x.atto'));
  assert.throws(() => checkRenamePath('MAIN.atto', paths, 'math.atto'), /conflicts/);
  assert.throws(() => checkRenamePath('lib.atto/a.atto', ['lib.atto', 'b.atto'], 'b.atto'), /conflicts/);
  assert.throws(() => checkRenamePath('../escape.atto', paths, 'math.atto'), /project-relative/);
  assert.throws(() => checkRenamePath('math.txt', paths, 'math.atto'), /project-relative/);
});

test('saved projects restore renamed, moved and deleted layouts', () => {
  const starter = ['main.atto', 'math.atto', 'fee.atto'];
  const files = [['app/main.atto', 'pub fnc main(): int { return 42; }'], ['lib/math.atto', 'use namespace math;']];
  const restored = readProject(serializeProject(files, '[package]\n'), starter);
  assert.deepEqual(restored.files, files);
  assert.equal(restored.manifest, '[package]\n');
  const tampered = JSON.parse(serializeProject(files, ''));
  tampered.entry = 'lib/math.atto';
  assert.throws(() => readProject(JSON.stringify(tampered), starter), /entry file/);
});

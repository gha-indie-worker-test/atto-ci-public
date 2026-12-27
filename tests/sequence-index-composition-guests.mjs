import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [forge, jsCompiler, cc = 'cc'] = process.argv.slice(2);
assert.ok(forge && jsCompiler,
  'Usage: node tests/sequence-index-composition-guests.mjs <oresforge> <bounded-sequence-v1.mjs> [cc]');
const { compileBoundedSequenceV1 } = await import(pathToFileURL(resolve(jsCompiler)).href);

const cases = [
  {
    name: 'first-denial-suppresses-later-output',
    ops: ['slots[index] = 40;', 'stdio.println(slots[0]);'],
    index: '4294967296', status: 10, stdout: '',
  },
  {
    name: 'denial-preserves-earlier-output',
    ops: ['slots[0] = 40;', 'stdio.println(slots[0]);', 'slots[index] = 50;',
      'stdio.println(slots[1]);'],
    index: '-4294967296', status: 10, stdout: '40\n',
  },
  {
    name: 'read-sees-earlier-write',
    ops: ['slots[index] = 40;', 'stdio.println(slots[index]);'],
    index: '1', status: 0, stdout: '40\n',
  },
  {
    name: 'later-write-wins',
    ops: ['slots[0] = 40;', 'slots[index] = 50;', 'stdio.println(slots[0]);',
      'stdio.println(slots[1]);'],
    index: '0', status: 0, stdout: '50\n22\n',
  },
  {
    name: 'distinct-writes-preserve-both-slots',
    ops: ['slots[0] = 40;', 'slots[index] = 50;', 'stdio.println(slots[0]);',
      'stdio.println(slots[1]);', 'stdio.println(slots[2]);'],
    index: '1', status: 0, stdout: '40\n50\n33\n',
  },
];

function run(executable, args, expectedStatus) {
  const result = spawnSync(executable, args, { encoding: 'utf8', timeout: 60_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null, executable);
  assert.equal(result.status, expectedStatus, result.stderr);
  assert.equal(result.stderr, '', executable);
  return result.stdout;
}

const work = mkdtempSync(join(tmpdir(), 'atto-sequence-composition-'));
try {
  for (const fixture of cases) {
    const source = [
      'fnc selector(): int { return ' + fixture.index + '; }',
      'pub fnc main(): void {',
      '    val Array<int> slots = [11, 22, 33];',
      '    val int index = selector();',
      ...fixture.ops.map(op => '    ' + op),
      '    return;',
      '}',
      '',
    ].join('\n');

    const path = join(work, fixture.name);
    writeFileSync(path + '.atto', source);
    writeFileSync(path + '.s',
      run(resolve(forge), ['emit-sequence-asm', 'x86_64', path + '.atto'], 0));
    run(cc, [path + '.s', '-o', path], 0);
    assert.equal(run(path, [], fixture.status), fixture.stdout, fixture.name);

    writeFileSync(path + '.mjs', compileBoundedSequenceV1(source, { allowStdio: true }));
    const guest = await import(pathToFileURL(path + '.mjs').href);
    let stdout = '';
    assert.equal(guest.main(value => {
      assert.equal(typeof value, 'bigint');
      stdout += String(value) + '\n';
    }), fixture.status, fixture.name);
    assert.equal(stdout, fixture.stdout, fixture.name);
  }
  console.log('Ordered sequence guests agree across Forge and JavaScript: ' + cases.length);
} finally {
  rmSync(work, { recursive: true, force: true });
}

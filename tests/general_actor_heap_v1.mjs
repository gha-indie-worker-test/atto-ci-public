#!/usr/bin/env node
// What the receives of a general actor create lives in that actor's own heap.
//
//   node tests/general_actor_heap_v1.mjs --compiler PATH [--sanitize 1] [--carriers 2,8]
//   --emit emit-hosted-nominal-object-v1    for a compiler that writes objects itself
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const option = (name, value) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? value : process.argv[at + 1];
};
const root = resolve(import.meta.dirname, '..');
const programs = join(root, 'tests/fixtures/general-actor-heap-v1');
const compiler = resolve(option('compiler'));
const emit = option('emit');
const clang = option('cc', 'clang');
const sanitize = option('sanitize', '0');
const carriers = option('carriers', '2,8').split(',');
const run = promisify(execFile);
const work = mkdtempSync(join(realpathSync(tmpdir()), 'atto-actor-heap-'));

const build = async (name) => {
  const source = join(programs, `${name}.atto`);
  const object = join(work, `${name}.o`);
  if (emit) {
    const { stdout } = await run(compiler, [emit, source], { encoding: 'buffer', maxBuffer: 1 << 26 });
    writeFileSync(object, stdout);
  } else {
    await run(compiler, ['--emit-nominal-llvm-v1', source, '-o', join(work, `${name}.ll`)]);
    await run(clang, ['-Wno-override-module', '-O1', '-c', join(work, `${name}.ll`), '-o', object]);
  }
  await run('bash', [join(root, 'scripts/build-native-source-cli.sh'), object, join(work, name)],
    { env: { ...process.env, SANITIZE: sanitize } });
  return join(work, name, 'native-cli');
};
const lines = (text) => text.split('\n').filter(Boolean);
const count = (all, line) => all.filter((each) => each === line).length;

const checks = {
  // Many receives wait at once, each with its own class values, text and arrays.
  values({ stdout, stderr }) {
    assert.deepEqual(lines(stdout), ['done 300']);
    assert.equal(stderr, '');
  },
  // State arrays outlive the heap of the actor that spawned theirs, and a full heap.
  arrays({ stdout, stderr }) {
    assert.deepEqual(lines(stdout).sort(), ['child 20000', 'kept 1001', 'kept 2004']);
    for (const actor of ['Parent', 'Keeper'])
      assert(lines(stderr).includes(`actor ${actor} restarted after a failure`), stderr);
  },
  // Too much for one actor ends that actor's turns and nobody else's.
  limit({ stdout, stderr }) {
    const printed = lines(stdout);
    for (const line of ['text 1', 'numbers 530000', 'objects 660001'])
      assert.equal(count(printed, line), 1, `${line} in\n${stdout}`);
    // What still fits after the restart depends on timing, but never all of it.
    assert(count(printed, 'text 3000') < 2 && count(printed, 'numbers 532999') < 9 && count(printed, 'objects 663000') < 9, stdout);
    for (const actor of ['Text', 'Numbers', 'Objects'])
      assert(lines(stderr).includes(`actor ${actor} restarted after a failure`), stderr);
  },
};
let passed = 0;
try {
  await Promise.all(Object.entries(checks).map(async ([name, check]) => {
    const program = await build(name);
    for (const n of carriers) {
      check(await run(program, ['--carriers', n, '--'], { timeout: 120_000 }));
      ++passed;
    }
  }));
  console.log(`GENERAL_ACTOR_HEAP_V1_PASS runs=${passed} sanitize=${sanitize}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

// syntax.json holds small actors and whether atto-source.java accepts each of them.
// This compiler must accept the same ones, so that an actor can move between them.
//   ATTO_LLVM=path/to/atto-llvm node --test tests/event_sourced_actor_v1_syntax.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';

const run = promisify(execFile);
const root = new URL('..', import.meta.url).pathname;
const compiler = process.env.ATTO_LLVM ?? join(root, 'nominal-compiler/target/debug/atto-llvm');
const programs = JSON.parse(readFileSync(join(root, 'tests/fixtures/event-sourced-actor-v1/syntax.json'), 'utf8'));
// The shared lexer has no hex integers and no line breaks inside strings.
const REFUSED_ONLY_HERE = ['i_hex', 't_multi'];

test('accepts the same programs as Java, and the output is valid LLVM IR', async () => {
  assert(programs.length >= 200);
  const dir = mkdtempSync(join(tmpdir(), 'atto-event-sourced-syntax-'));
  const wrong = [], queue = [...programs];
  const worker = async () => {
    for (let program; (program = queue.pop());) {
      const [atto, ir] = [join(dir, `${program.name}.atto`), join(dir, `${program.name}.ll`)];
      writeFileSync(atto, program.source);
      const error = await run(compiler, ['--event-sourced-actor-v1', atto, '-o', ir]).then(() => null, e => e.stderr);
      if ((error === null) !== (program.java && !REFUSED_ONLY_HERE.includes(program.name))) wrong.push(`${program.name}: ${error ?? 'accepted'}`);
      if (error !== null && !/^(E_EVENT_SOURCED_ACTOR: |E_CONST_OVERFLOW: |\d+:\d+: E_)/.test(error)) wrong.push(`${program.name}: bad error ${error}`);
      if (error === null) await run(process.env.CC ?? 'clang', ['-Wno-override-module', '-c', ir, '-o', `${ir}.o`]).catch(e => wrong.push(`${program.name}: ${e.stderr}`));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  rmSync(dir, {recursive: true, force: true});
  assert.deepEqual(wrong, []);
});

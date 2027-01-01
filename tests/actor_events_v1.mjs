#!/usr/bin/env node
// What a program writes down about its general actors (docs/ACTOR_EVENTS_V1.md).
//
//   node tests/actor_events_v1.mjs --compiler PATH [--sanitize 1] [--carriers 1,4]
//   --emit emit-hosted-nominal-object-v1    for a compiler that writes objects itself
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const option = (name, value) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? value : process.argv[at + 1];
};
const root = resolve(import.meta.dirname, '..');
const programs = join(root, 'tests/fixtures/actor-events-v1');
const compiler = resolve(option('compiler'));
const emit = option('emit');
const clang = option('cc', 'clang');
const carriers = option('carriers', '1,4').split(',');
const run = promisify(execFile);
const work = mkdtempSync(join(realpathSync(tmpdir()), 'atto-actor-events-'));
const BUFFER = 256;

async function build(name, events) {
  const source = join(programs, `${name}.atto`), object = join(work, `${name}.o`), output = join(work, `${name}-${events}`);
  if (emit) {
    const { stdout } = await run(compiler, [emit, source], { encoding: 'buffer', maxBuffer: 1 << 26 });
    writeFileSync(object, stdout);
  } else {
    await run(compiler, ['--emit-nominal-llvm-v1', source, '-o', join(work, `${name}.ll`)]);
    await run(clang, ['-Wno-override-module', '-O1', '-c', join(work, `${name}.ll`), '-o', object]);
  }
  await run('bash', [join(root, 'scripts/build-native-source-cli.sh'), object, output],
    { env: { ...process.env, SANITIZE: option('sanitize', '0'), ATTO_ACTOR_EVENTS: events, ATTO_RUNTIME_OBJECTS: join(work, 'runtime') } });
  return join(output, 'native-cli');
}
function execute(binary, lanes, file) {
  const result = spawnSync(binary, ['--carriers', lanes, ...(file ? ['--actor-events', file] : []), '--'], { encoding: 'utf8', timeout: 120000 });
  return { code: result.status, out: result.stdout.split('\n').sort(), err: result.stderr };
}

// Reads a file and checks what is true of every one.
function read(file) {
  const text = readFileSync(file, 'utf8');
  assert(text.endsWith('\n'));
  const [version, ...rows] = text.slice(0, -1).split('\n').map((line) => line.split('\t'));
  assert.deepEqual(version, ['atto-actor-events-v1']);
  assert.deepEqual(rows.pop(), ['end', String(rows.filter(([kind]) => kind === 'event').length)]);
  const actors = new Map(), events = [];
  for (const [row, ...fields] of rows) {
    if (row === 'actor') {
      assert(!events.length && fields.length === 4);
      const [id, name, kept, dropped] = fields;
      assert(!actors.has(id));
      actors.set(id, { name, kept: Number(kept), dropped: Number(dropped), seen: 0, incarnation: 1 });
    } else {
      assert.equal(row, 'event');
      assert.equal(fields.length, 7);
      const [sequence, actor, incarnation, image, kind, peer, mail] = fields;
      events.push({ sequence: Number(sequence), actor, incarnation: Number(incarnation), image, kind, peer, mail });
    }
  }
  const complete = [...actors.values()].every(({ dropped }) => !dropped);
  const sent = new Set(), received = new Set(), spawned = new Set(), ended = new Set();
  let last = -1;
  for (const event of events) {
    const actor = actors.get(event.actor), key = `${event.peer}:${event.mail}`;
    assert(actor && event.image === '1');
    assert(complete ? event.sequence === last + 1 : event.sequence > last);
    last = event.sequence;
    actor.seen += 1;
    assert(!ended.has(event.actor), 'nothing follows the end of an actor');
    if (event.kind === 'restart') actor.incarnation += 1;
    assert.equal(event.incarnation, actor.incarnation);
    assert.equal(event.peer !== '-', ['spawn', 'send', 'mailbox_pressure'].includes(event.kind));
    assert(event.peer === '-' || actors.has(event.peer));
    assert.equal(event.mail !== '-', ['send', 'receive'].includes(event.kind));
    if (event.kind === 'spawn') spawned.add(event.peer);
    if (event.kind === 'send') { assert(!sent.has(key)); sent.add(key); }
    if (event.kind === 'receive') {
      const mail = `${event.actor}:${event.mail}`;
      assert(!received.has(mail), 'a message is received once');
      received.add(mail);
      if (complete) assert(spawned.has(event.actor) && sent.has(mail), 'a message is received after it was sent');
    }
    if (['stop', 'cancel'].includes(event.kind)) ended.add(event.actor);
  }
  for (const [id, actor] of actors) {
    assert.equal(actor.seen, actor.kept);
    assert(actor.kept <= BUFFER && (!actor.dropped || actor.kept === BUFFER));
    assert(id === '0' || ended.has(id), 'every actor has ended');
  }
  const history = (name) => events.filter(({ actor }) => actors.get(actor).name === name)
    .map(({ kind, peer, mail }) => [kind, peer === '-' ? '' : actors.get(peer).name, mail === '-' ? '' : mail].filter(Boolean).join(' '));
  return { actors, events, history };
}

const checks = {
  family({ history }) {
    assert.deepEqual(history('main'), ['spawn Parent', 'send Parent 0']);
    assert.deepEqual(history('Parent'), ['receive 0', 'spawn Child', 'send Child 0', 'send Child 1', 'stop']);
    assert.deepEqual(history('Child'), ['receive 0', 'receive 1', 'stop']);
  },
  // A failed turn has spawned its actor, but its message was never sent.
  failures({ history, actors }) {
    const failed = (mail) => [`receive ${mail}`, 'spawn Sink', 'panic_notice'];
    assert.deepEqual(history('Fragile'), ['receive 0', 'spawn Sink', 'send Sink 0',
      ...[1, 2, 3].flatMap((mail) => [...failed(mail), 'restart']), ...failed(4), 'stop']);
    assert.deepEqual(history('Sink'), ['receive 0', 'stop', 'stop', 'stop', 'stop', 'stop']);
    assert.deepEqual([...actors.values()].map(({ name }) => name).sort(), ['Fragile', 'Sink', 'Sink', 'Sink', 'Sink', 'Sink', 'main']);
  },
  pressure({ history, actors }) {
    const main = actors.get('0');
    assert.equal(main.kept + main.dropped, 701);
    assert(main.dropped && history('main').every((event) => /^(send Slow \d+|mailbox_pressure Slow)$/.test(event)));
    assert(history('main').includes('mailbox_pressure Slow'));
    assert.equal(history('Slow').at(-1), 'stop');
  },
};

try {
  for (const [name, check] of Object.entries(checks)) {
    const [plain, recorded] = [await build(name, '0'), await build(name, '1')];
    for (const lanes of carriers) {
      const file = join(work, `${name}-${lanes}.tsv`);
      const expected = execute(plain, lanes);
      const quiet = execute(recorded, lanes);
      const loud = execute(recorded, lanes, file);
      assert.deepEqual(quiet, expected, `${name}: not asked to record`);
      assert.deepEqual(loud, expected, `${name}: recording`);
      check(read(file));
      const before = readFileSync(file);
      const again = execute(recorded, lanes, file);
      assert(again.code !== 0 && again.out.join('') === '' && again.err.includes('--actor-events needs the path of a new file'));
      assert(before.equals(readFileSync(file)), 'an existing file is never changed');
    }
    // Without the build switch the program has no part of this.
    const file = join(work, `${name}-none.tsv`);
    assert.notEqual(execute(plain, '1', file).code, 0);
    assert(!existsSync(file) && !readFileSync(plain).includes('atto-actor-events-v1\n'));
  }
  console.log(`ATTO_ACTOR_EVENTS_PASS programs=${Object.keys(checks).length} carriers=${carriers} sanitized=${option('sanitize', '0')}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

// Compiles event-sourced actors with atto-llvm and runs them on real SQLite files.
//   ATTO_LLVM=path/to/atto-llvm node --test tests/event_sourced_actor_v1.test.mjs
// storage-vectors-v1.json comes from atto-spec. The Java runtime produced its bytes and rows.
import {after, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {promisify} from 'node:util';

const run = promisify(execFile);
const root = new URL('..', import.meta.url).pathname;
const fixtures = join(root, 'tests/fixtures/event-sourced-actor-v1');
const compiler = process.env.ATTO_LLVM ?? join(root, 'nominal-compiler/target/debug/atto-llvm');
const cxx = process.env.CXX ?? 'clang++';
const sanitize = (process.env.ES_SANITIZE ?? 'address,undefined') && [`-fsanitize=${process.env.ES_SANITIZE ?? 'address,undefined'}`];
const vectors = JSON.parse(readFileSync(join(fixtures, 'storage-vectors-v1.json'), 'utf8'));
const bank_source = readFileSync(join(fixtures, 'bank_account.atto'), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'atto-event-sourced-'));
after(() => rmSync(dir, {recursive: true, force: true}));
let files = 0;
const fresh = suffix => join(dir, `${++files}${suffix}`);

const host_object = (async () => {
  const out = fresh('.o');
  await run(cxx, ['-std=c++17', '-O1', '-g', '-Wall', '-Wextra', '-Werror', '-pedantic', ...sanitize,
    `-I${join(root, 'src/main/cpp/oreslang/runtime')}`, '-c', join(root, 'tests/event_sourced_actor_v1_host.cpp'), '-o', out]);
  return out;
})();
host_object.catch(() => {});

async function compile(source) {
  const [atto, ir] = [fresh('.atto'), fresh('.ll')];
  writeFileSync(atto, source);
  await run(compiler, ['--event-sourced-actor-v1', atto, '-o', ir]);
  return ir;
}
const built = new Map();
function build(source) {
  if (!built.has(source)) built.set(source, (async () => {
    const [ir, object, out] = [await compile(source), await host_object, fresh('.host')];
    await run(cxx, ['-O1', '-Wno-override-module', ...sanitize, ir, object, '-lsqlite3', '-o', out]);
    return out;
  })());
  return built.get(source);
}

// One running host. ask() sends a line and returns the answer's words.
async function start(source, db, {tenant = 'tenant-a', actor = 'account-42', epoch}) {
  const child = spawn(await build(source), [db, tenant, actor, String(epoch)], {stdio: ['pipe', 'pipe', 'inherit']});
  child.stdin.on('error', () => {}); // The child was killed.
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  const exited = new Promise(done => child.on('exit', done));
  const read = async () => (await lines.next()).value;
  const owner = {
    first: await read(),
    async ask(operation, command, how = 'submit') {
      child.stdin.write(`${how} ${operation} ${command.toString('hex')}\n`);
      const line = await read();
      if (line === undefined || line === 'holding') return line;
      const [, status, version, age, state, detail] = /^(\S+) (\S+) (\S+) (\S+) (.*)$/.exec(line);
      return {status, version: Number(version), duplicate: age === 'duplicate', state, detail: Buffer.from(detail, 'hex').toString()};
    },
    kill() { child.kill('SIGKILL'); return exited; },
    close() { child.stdin.end(); return exited; },
  };
  if (owner.first.startsWith('ready ')) {
    const [, version, state, replayed] = owner.first.split(' ');
    Object.assign(owner, {version: Number(version), state, replayed: Number(replayed)});
  }
  return owner;
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function parse_type(text) {
  const [form, ...lines] = text.split('\n');
  if (lines.length === 0) return {form: 'scalar', cases: [{name: '', fields: [['', text]]}]};
  const fields = part => part === '' ? [] : part.split(',').map(field => field.split(':'));
  return {form, cases: lines.slice(0, -1).map(line => form === 'record' ? {name: '', fields: fields(line)}
    : {name: line.slice(0, line.indexOf('{')), fields: fields(line.slice(line.indexOf('{') + 1, -1))})};
}
function encode(text, value) {
  const {form, cases} = parse_type(text);
  const one = form === 'enum' ? cases.find(c => c.name === value.case) : cases[0];
  const out = form === 'enum' ? [Buffer.from([0, 0, 0, cases.indexOf(one) + 1])] : [];
  for (const [name, type] of one.fields) {
    const field = form === 'scalar' ? value : value.fields[name];
    const bytes = Buffer.alloc(type === 'int' ? 8 : type === 'bool' ? 1 : 4);
    if (type === 'int') bytes.writeBigInt64BE(BigInt(field));
    else if (type === 'bool') bytes[0] = Number(field);
    else bytes.writeUInt32BE(Buffer.byteLength(field));
    out.push(bytes, type === 'string' ? Buffer.from(field) : Buffer.alloc(0));
  }
  return Buffer.concat(out);
}

const bank = vectors.streams.find(s => s.slot === 'BankAccount.account');
const command = (name, fields = {}) => encode(bank.command_type, {case: name, fields});
const account = (owner, balance, closed = false) => encode(bank.state_type, {fields: {owner, balance, closed}}).toString('hex');
const int = n => encode('int', String(n));
const counter = ({event = 'Added { amount: int }, Reset', decide = 'if (change == 0) { return Ok([Ev.Reset]); } return Ok([Ev.Added({ amount: change })]);',
  apply = 'on Ev.Added { amount } -> total + amount; on Ev.Reset -> 0;', initial = '0', name = 'Counter'} = {}) => `
define enum Ev { ${event} }
define durable actor ${name} implements EventSourced<int, int, Ev> as
  state { let int total = ${initial}; }
  pure decide(int total, int change): Result<Array<Ev>, string> { ${decide} }
  pure apply_event(int total, Ev event): int { return match event over ${apply} end; }
end`;
const first_counter = counter({event: 'Added { amount: int }', decide: 'return Ok([Ev.Added({ amount: change })]);', apply: 'on Ev.Added { amount } -> total + amount;'});

function rows(file) {
  const db = new DatabaseSync(file, {readOnly: true});
  const out = {};
  for (const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all())
    out[name] = db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all().map(row => Object.fromEntries(Object.entries(row)
      .map(([key, value]) => [key, value instanceof Uint8Array ? {blob: Buffer.from(value).toString('hex')} : String(value)])));
  db.close();
  return out;
}
function load(stream) {
  const file = fresh('.db'), db = new DatabaseSync(file);
  for (const sql of vectors.schema) db.exec(sql);
  for (const [table, list] of Object.entries(stream.rows)) for (const row of list) {
    const values = Object.entries(row).map(([key, value]) => value.blob !== undefined ? Buffer.from(value.blob, 'hex')
      : ['version', 'epoch', 'schema', 'first_version', 'last_version', 'event_count'].includes(key) ? BigInt(value) : value);
    db.prepare(`INSERT INTO ${table} VALUES(${values.map(() => '?').join(',')})`).run(...values);
  }
  db.close();
  return file;
}
// Each compiler has its own replay rules, and the result digest covers them.
function with_rules(stored, rules_of) {
  const out = structuredClone(stored);
  out.command_v2_receipts.forEach((receipt, i) => {
    receipt.result_bytes.blob = receipt.result_bytes.blob.slice(0, -64) + rules_of(receipt, i);
    out.command_v2_receipt_proofs[i].result_digest = sha(Buffer.from(receipt.result_bytes.blob, 'hex'));
  });
  return out;
}

describe('event-sourced actors', {concurrency: 4}, () => {
  test('values have the bytes that Java writes, and no others are read', async () => {
    const child = spawn(await build(bank_source), ['--types'], {stdio: ['pipe', 'pipe', 'inherit']});
    const h = text => Buffer.from(text).toString('hex') || '-';
    const asked = [];
    for (const {type, value, encoding, identity} of vectors.values) {
      assert.equal(encode(type, value).toString('hex'), encoding);
      asked.push([`value ${h(type)} ${encoding}`, `${encoding} ${identity}`]);
    }
    for (const {type, bytes, error} of vectors.invalid_bytes) asked.push([`value ${h(type)} ${bytes || '-'}`, error]);
    for (const type of vectors.invalid_types) asked.push([`value ${h(type)} -`, 'UNSUPPORTED_TYPE']);
    for (const {from, to, allowed} of vectors.type_changes) asked.push([`extends ${h(to)} ${h(from)}`, String(allowed)]);
    // Every way to pad the last SHA-256 block.
    for (let length = 0; length < 130; length++) {
      const bytes = Buffer.alloc(length, length + 1);
      asked.push([`sha256 ${bytes.toString('hex') || '-'}`, sha(bytes)]);
    }
    child.stdin.end(asked.map(([line]) => line + '\n').join(''));
    const answers = [];
    for await (const line of createInterface({input: child.stdout})) answers.push(line);
    assert.deepEqual(answers.map((answer, i) => [asked[i][0], answer]), asked);
  });

  test('fields are stored in the same order as in Java', async () => {
    const {declared, type} = vectors.field_order;
    const zero = {int: '0', bool: 'false', string: '""'};
    const ir = readFileSync(await compile(`define record Order as ${declared.map(f => f + ';').join(' ')} end
      define durable actor Orders implements EventSourced<Order, int, int> as
        state { let Order order = Order { ${declared.map(f => f.replace(/:(.*)/, (_, t) => `: ${zero[t]}`)).join(', ')} }; }
        pure decide(Order order, int c): Result<Array<int>, string> { return Ok([]); }
        pure apply_event(Order order, int e): Order { return order; }
      end`), 'utf8');
    const stored = /^@state_type = .* c"(.*)"$/m.exec(ir)[1];
    assert.equal(Buffer.from(stored.replaceAll('\\', ''), 'hex').toString(), type + '\0');
  });

  for (const stream of vectors.streams) test(`${stream.name}: the file has the rows that Java wrote`, async () => {
    const sources = stream === bank ? [bank_source, bank_source] : [first_counter, counter()];
    const db = fresh('.db');
    for (const [i, {epoch}] of stream.owners.entries()) {
      const owner = await start(sources[i], db, {...stream, epoch});
      for (const op of stream.operations.filter(o => o.epoch === epoch)) {
        const reply = await owner.ask(op.operation_id, encode(stream.command_type, op.command));
        assert.deepEqual([reply.status, reply.version, reply.duplicate, reply.state],
          [op.status, Number(op.version), op.duplicate, op.state === null ? '-' : encode(stream.state_type, op.state).toString('hex')], op.operation_id);
      }
      await owner.close();
    }
    const found = rows(db);
    const own = found.command_v2_receipts.map(r => r.result_bytes.blob.slice(-64));
    assert(own.every(rules => !stream.owners.some(o => o.replay_rules === rules)));
    assert.equal(new Set(own).size, stream === bank ? 1 : 2, 'a new apply_event has new replay rules');
    assert.deepEqual(found, with_rules(stream.rows, (_, i) => own[i]));
  });

  test('takes over a stream that Java wrote', async () => {
    const db = load(bank);
    const owner = await start(bank_source, db, {epoch: 8});
    assert.deepEqual([owner.version, owner.state, owner.replayed], [4, account('Zoë', 0, true), 4], 'replays, because Java has other rules');
    const retry = await owner.ask('op-2', command('Deposit', {amount: 1000}));
    assert.deepEqual([retry.status, retry.version, retry.duplicate, retry.state], ['COMMITTED', 2, true, account('Zoë', 1000)]);
    assert.equal((await owner.ask('op-2', command('Deposit', {amount: 1001}))).status, 'CONFLICT');
    await owner.close();
    assert.deepEqual(rows(db).command_v2_events, bank.rows.command_v2_events);

    const evolved = vectors.streams.find(s => s.slot === 'Counter.total');
    const second = load(evolved), next = {actor: evolved.actor, epoch: 3};
    const one = await start(counter(), second, next);
    assert.deepEqual([one.version, one.state, one.replayed], [3, int(2).toString('hex'), 3]);
    assert.equal((await one.ask('add-3', int(3))).version, 4);
    await one.close();
    const two = await start(counter(), second, {...next, epoch: 4});
    assert.deepEqual([two.version, two.state, two.replayed], [4, int(5).toString('hex'), 0], 'now starts from stored state');
    await two.close();
    assert.equal(rows(second).command_v2_events.at(-1).schema, '2');
  });

  test('a kill before the commit loses the command, and a kill after it does not', async () => {
    const db = fresh('.db'), open = command('Open', {owner: 'Ada'}), deposit = command('Deposit', {amount: 7});
    let owner = await start(bank_source, db, {epoch: 1});
    await owner.ask('open', open);
    assert.equal(await owner.ask('d', deposit, 'hold-before'), 'holding');
    await owner.kill();
    owner = await start(bank_source, db, {epoch: 2});
    assert.deepEqual([owner.version, owner.state], [1, account('Ada', 0)]);
    assert.equal(await owner.ask('d', deposit, 'hold-after'), 'holding');
    await owner.kill();
    owner = await start(bank_source, db, {epoch: 3});
    assert.deepEqual([owner.version, owner.state], [2, account('Ada', 7)]);
    const retry = await owner.ask('d', deposit);
    assert.deepEqual([retry.status, retry.version, retry.duplicate], ['COMMITTED', 2, true]);
    await owner.close();
  });

  test('random kills lose no acknowledged command and repeat none', async () => {
    const db = fresh('.db');
    let acknowledged = 0, balance = 0, epoch = 0, resent = 0;
    for (let kills = 0; kills < 25; kills++) {
      const owner = await start(bank_source, db, {epoch: ++epoch});
      // One more command than was acknowledged can be stored.
      assert(owner.version === acknowledged || owner.version === acknowledged + 1, `${owner.version} after ${acknowledged}`);
      if (owner.version > acknowledged) resent++;
      const last = acknowledged + 2 + Math.floor(Math.random() * 4);
      for (;;) {
        const next = acknowledged + 1;
        if (next === last + 1) setTimeout(() => owner.kill(), Math.random() * 20); // Commands continue until it dies.
        const reply = await owner.ask(`op-${next}`, next === 1 ? command('Open', {owner: 'Ada'}) : command('Deposit', {amount: next}));
        if (reply === undefined) break;
        if (next > 1) balance += next;
        assert.deepEqual([reply.status, reply.version, reply.state], ['COMMITTED', next, account('Ada', balance)]);
        acknowledged = next;
      }
    }
    const owner = await start(bank_source, db, {epoch: ++epoch});
    console.log(`25 kills, ${acknowledged} acknowledged commands, ${resent} kills between commit and reply`);
    assert(acknowledged >= 50);
    assert(owner.version - acknowledged <= 1);
    await owner.close();
  });

  test('an owner that was replaced can neither write nor look up', async () => {
    const db = fresh('.db');
    const old = await start(bank_source, db, {epoch: 1});
    await old.ask('open', command('Open', {owner: 'Ada'}));
    const owner = await start(bank_source, db, {epoch: 2});
    assert.deepEqual([(await old.ask('open', command('Open', {owner: 'Ada'}))).status, (await old.ask('x', command('Close'))).status], ['STALE', 'UNAVAILABLE']);
    assert.equal((await owner.ask('d', command('Deposit', {amount: 1}))).version, 2);
    assert.equal((await start(bank_source, db, {epoch: 1})).first, 'failed STALE_EPOCH');
    await Promise.all([old.close(), owner.close()]);
  });

  test('a refused command stores nothing', async () => {
    const db = fresh('.db'), max = 2n ** 63n - 1n;
    const owner = await start(bank_source, db, {epoch: 1});
    await owner.ask('open', command('Open', {owner: 'Ada'}));
    await owner.ask('max', command('Deposit', {amount: max}));
    const before = rows(db);
    const refused = async (op, bytes, detail) => assert.deepEqual(await owner.ask(op, bytes), {status: 'REFUSED', version: 0, duplicate: false, state: '-', detail});
    await refused('one', command('Deposit', {amount: 1}), 'ArithmeticOverflowError');
    await refused('zero', command('Deposit', {amount: 0}), 'the amount must be positive');
    await refused('big', command('Open', {owner: 'x'.repeat(1 << 20)}), 'INVALID_COMMAND: TOO_LARGE');
    await refused('bad', Buffer.from('00000009', 'hex'), 'INVALID_COMMAND: UNKNOWN_CASE');
    await refused('Zoë', command('Close'), 'INVALID_OPERATION_ID');
    assert.deepEqual(rows(db), before);
    const none = await start(counter({decide: 'return Ok([]);'}), db, {actor: 'counter', epoch: 1});
    assert.equal((await none.ask('a', int(1))).status, 'NO_CHANGE');
    await Promise.all([owner.close(), none.close()]);
  });

  test('a changed program replays, and keeps or refuses old events', async () => {
    const db = fresh('.db'), actor = 'c';
    let epoch = 0;
    const open = async (source, check, commands = []) => {
      const owner = await start(source, db, {actor, epoch: ++epoch});
      if (typeof check === 'string') assert.equal(owner.first, `failed ${check}`);
      else assert.deepEqual([owner.version, BigInt('0x' + owner.state), owner.replayed], [check[0], BigInt(check[1]), check[2]]);
      for (const [op, n] of commands) assert.equal((await owner.ask(op, int(n))).status, 'COMMITTED');
      await owner.close();
    };
    await open(first_counter, [0, 0, 0], [['a', 5], ['b', 6]]);
    await open(first_counter, [2, 11, 0]);
    await open(first_counter.replace('return Ok([Ev', 'if (change < 0) { return Err("no"); } return Ok([Ev'), [2, 11, 0]);
    await open(first_counter.replaceAll('change', 'delta').replace('define enum', '// comment\ndefine enum'), [2, 11, 0]);
    await open(first_counter.replace('total + amount', 'total + amount * 2'), [2, 22, 2]);
    await open(first_counter.replace('int total = 0', 'int total = 100'), [2, 111, 2]);
    await open(counter(), [2, 11, 2], [['r', 0], ['c', 3]]);
    await open(counter({event: 'Reset, Added { amount: int }'}), 'EVENT_TYPE_CHANGED');
    await open(counter({event: 'Plus { amount: int }, Reset', decide: 'return Ok([Ev.Reset]);', apply: 'on Ev.Plus { amount } -> total + amount; on Ev.Reset -> 0;'}), 'EVENT_TYPE_CHANGED');
    await open(first_counter, 'UNKNOWN_CASE');
    await open(counter(), [4, 3, 0]);
    await open(counter({name: 'Other'}), [0, 0, 0]);
    const text = first_counter.replace('<int, int, Ev>', '<string, int, Ev>').replace('int total = 0', 'string total = "s"').replace('decide(int', 'decide(string')
      .replace('apply_event(int total, Ev event): int', 'apply_event(string total, Ev event): string').replace('total + amount', 'total').replace('Added { amount: int }', 'Added { amount: int }, Reset')
      .replace('-> total;', '-> total; on Ev.Reset -> "reset";');
    const changed = await start(text, db, {actor, epoch: ++epoch});
    assert.deepEqual([changed.version, changed.state, changed.replayed], [4, encode('string', 'reset').toString('hex'), 4]);
    const retry = await changed.ask('a', int(5));
    assert.deepEqual([retry.status, retry.version, retry.state, retry.detail], ['COMMITTED', 1, '-', 'STATE_TYPE_CHANGED']);
    await changed.close();
  });

  test('damaged data stops the owner', async () => {
    const good = fresh('.db');
    const owner = await start(bank_source, good, {epoch: 1});
    await owner.ask('open', command('Open', {owner: 'Ada'}));
    await owner.ask('d', command('Deposit', {amount: 1000}));
    await owner.ask('close', command('Close'));
    await owner.close();
    const free = trigger => `DROP TRIGGER ${trigger};`;
    for (const [sql, code, replay = code] of [
      ["UPDATE command_v2_events SET payload=x'00000001' WHERE version=4", 'CORRUPT_JOURNAL_PAYLOAD'],
      ['UPDATE command_v2_events SET schema=2 WHERE version=4', 'INCOMPLETE_COMMAND_JOURNAL'],
      ['DELETE FROM command_v2_events WHERE version=4', 'JOURNAL_GAP'],
      ['DELETE FROM command_v2_events WHERE version=3', 'INCOMPLETE_COMMAND_JOURNAL'],
      ['UPDATE command_v2_heads SET version=3', 'CORRUPT_COMMAND_RECORD'],
      ['UPDATE command_v2_heads SET version=5', 'JOURNAL_GAP'],
      [free('command_v2_event_digest_no_delete') + 'DELETE FROM command_v2_event_digests WHERE version=4', 'CORRUPT_JOURNAL_PAYLOAD'],
      [free('command_v2_immutable_update') + "UPDATE command_v2_receipts SET result_bytes=x'00' WHERE op_id='close'", 'CORRUPT_COMMAND_RESULT'],
      [free('command_v2_immutable_delete') + "DELETE FROM command_v2_receipts WHERE op_id='close'", 'UNINDEXED_JOURNAL'],
      [free('command_v2_receipt_proof_no_delete') + "DELETE FROM command_v2_receipt_proofs WHERE op_id='close'", 'UNVERIFIED_COMMAND_RECORD'],
      [free('command_v2_event_type_no_update') + 'UPDATE command_v2_event_types SET schema=2', 'CORRUPT_EVENT_TYPES'],
      // Only a full replay reads older events.
      ["UPDATE command_v2_events SET payload=x'00' WHERE version=2", null, 'CORRUPT_JOURNAL_PAYLOAD'],
      ['DELETE FROM command_v2_events WHERE version=2', null, 'JOURNAL_GAP'],
      [free('command_v2_immutable_delete') + "DELETE FROM command_v2_receipts WHERE op_id='d'", null, 'UNINDEXED_JOURNAL'],
    ]) {
      const db = fresh('.db');
      copyFileSync(good, db);
      const edit = new DatabaseSync(db);
      edit.exec(sql);
      edit.close();
      for (const [source, expected] of [[bank_source, code], [bank_source.replace('owner: "", balance: 0', 'owner: "?", balance: 0'), replay]]) {
        const opened = await start(source, db, {epoch: 2});
        if (expected) assert.equal(opened.first, `failed ${expected}`, sql);
        else assert.equal(opened.version, 4, sql);
        await opened.close();
      }
    }
  });
});

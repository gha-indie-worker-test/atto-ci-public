// Transactions over several event-sourced actors, in a .NET program.
//   node --test ci/event-sourced-transactions.mjs     HOST is a built Transactions.cs, and LLVM the
//                                                     checkout that has the shared rows
// ci/test-event-sourced-actors.sh runs it.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {promisify} from 'node:util';

const host = process.env.HOST, vectors = join(process.env.LLVM, 'tests/fixtures/event-sourced-actor-v1/transaction-vectors-v1.json');
const dir = mkdtempSync(join(tmpdir(), 'atto-net-transactions-'));
const running = new Set();
after(() => {
  for (const child of running) child.kill('SIGKILL');
  rmSync(dir, {recursive: true, force: true});
});
function query(file, sql) {
  const db = new DatabaseSync(file, {readOnly: true});
  try { return db.prepare(sql).all(); } finally { db.close(); }
}

test('the file has the rows of the Rust journal', async () => {
  const file = join(dir, 'rows.db');
  await promisify(execFile)(host, ['steps', file, vectors]);
  const tables = {streams: 'id', events: 'stream,sequence', operations: 'stream,head,operation', outbox: 'entry'};
  const plain = value => value instanceof Uint8Array ? {blob: Buffer.from(value).toString('hex')} : String(value);
  const rows = Object.fromEntries(Object.entries(tables).map(([table, order]) => [table, query(file, `SELECT * FROM ${table} ORDER BY ${order}`)
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)])))]));
  assert.deepEqual(rows, JSON.parse(readFileSync(vectors, 'utf8')).rows);
});

test('random kills never leave half a transfer, and lose no answer', {timeout: 240_000}, async () => {
  const file = join(dir, 'kills.db'), count = 5, kills = 15, acknowledged = new Map();
  // What every account must have, from the names of the transfers that are stored.
  const stored = () => {
    const found = new Map();
    for (const {operation, parts, yes} of query(file, `SELECT operation, count(*) AS parts, sum(substr(reply,1,1)=x'01') AS yes
      FROM operations WHERE operation LIKE 't-%' GROUP BY operation`)) {
      assert.equal(parts, 2, operation);
      assert(yes === 0 || yes === 2, operation);
      found.set(operation, yes === 2 ? 'Committed' : 'Refused');
    }
    const balances = Array(count).fill(1000);
    for (const [operation, status] of found) {
      const [from, to, amount] = operation.split('-').slice(3).map(Number);
      if (status === 'Committed') { balances[from] -= amount; balances[to] += amount; }
    }
    return [found, balances];
  };
  for (let run = 0; run <= kills; run++) {
    const expected = run ? stored()[1] : Array(count).fill(1000);
    const child = spawn(host, ['move', file, String(count), String(run)], {stdio: ['ignore', 'pipe', 'inherit']});
    running.add(child);
    const ended = once(child, 'exit'), balances = [];
    let left = 2 + Math.floor(Math.random() * 20);
    for await (const line of createInterface({input: child.stdout})) {
      const [word, name, value] = line.split(' ');
      if (word === 'open') {
        balances[name] = Number(value);
        if (balances.length === count) assert.deepEqual(balances, expected, `run ${run}`);
      } else {
        acknowledged.set(name, value);
        if (--left === 0) setTimeout(() => child.kill('SIGKILL'), Math.random() * 10);
      }
    }
    assert.equal((await ended)[1], 'SIGKILL', 'it runs until it is killed');
    running.delete(child);
    assert.equal(balances.length, count);
    const [found] = stored();
    for (const [name, status] of acknowledged) assert.equal(found.get(name), status, name);
  }
  const [found] = stored(), refused = [...found.values()].filter(status => status === 'Refused').length;
  console.log(`${kills + 1} kills, ${acknowledged.size} answers, ${found.size - acknowledged.size} stored without one, ${refused} refused`);
  assert(acknowledged.size >= 2 * kills && refused > 0 && refused < found.size);
});

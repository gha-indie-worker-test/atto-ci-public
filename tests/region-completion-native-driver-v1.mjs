import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const [binary, manifest] = process.argv.slice(2);
const { cases } = JSON.parse(readFileSync(manifest, 'utf8'));
assert.equal(cases.length, 12);
let count = 0;
for (const c of cases) {
    const input = c.events.join('\n') + '\n';
    const expected = c.expected.map(x => x ? '1\n' : '0\n').join('');
    const r = spawnSync(binary, [], {input, encoding: 'utf8', timeout: 5000});
    assert.ifError(r.error);
    assert.equal(r.status, 0, `${c.id}: ${r.stderr}`);
    assert.equal(r.stderr, '', c.id);
    assert.equal(r.stdout, expected, c.id);
    count += c.events.length;
}
assert.equal(count, 92);
console.log(`HOST_ONLY: ${cases.length} traces, ${count} decisions`);

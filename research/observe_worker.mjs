// Controlled fixture only. Use the exact reviewed host module bytes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const bytes = readFileSync(process.argv[2]);
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '2aa9f1b7a1b54f8d3990c7f1891c9f7ba85a3c3ae3b9dcf2654e07373c8252a2');
const { copyOwnedValue } = await import('data:text/javascript;base64,' + bytes.toString('base64'));

// One process-wide identity table for all observations, including buffers
// behind overlapping views. No actor-specific names or identity resets.
const ids = new Map();
function observe(root) {
  const nodes = [], local = new Map();
  function visit(obj) {
    if (local.has(obj)) return local.get(obj);
    const i = nodes.length;
    local.set(obj, i);
    if (!ids.has(obj)) ids.set(obj, String(ids.size + 1));
    let tag, edges;
    if (obj instanceof ArrayBuffer) {
      tag = ['buffer', ...new Uint8Array(obj)];
      edges = [];
    } else if (obj instanceof Uint8Array) {
      tag = ['u8', obj.byteOffset, obj.byteLength];
      edges = [obj.buffer];
    } else {
      assert.equal(Object.getPrototypeOf(obj), Object.prototype);
      const keys = Reflect.ownKeys(obj).sort();
      tag = ['record', ...keys];
      edges = keys.map(k => obj[k]);
    }
    const row = [ids.get(obj), JSON.stringify(tag), []];
    nodes.push(row);
    row[2] = edges.map(visit);
    return i;
  }
  visit(root);
  return nodes;
}

const data = new Uint8Array([7, 8, 9, 10]);
const leaf = { left: data.subarray(0, 3), right: data.subarray(1) };
const sender = { first: leaf, again: leaf };
sender.self = sender;
const before = observe(sender);
const a = copyOwnedValue(sender);
const b = copyOwnedValue(sender);
assert.deepEqual(observe(sender), before);
const result = { sender: before, a: observe(a), b: observe(b) };

// Exercise both within-copy aliasing and between-copy separation.
data[1] = 40;
a.first.left[1] = 50;
assert.deepEqual([data[1], a.again.right[0], b.first.left[1]], [40, 50, 8]);
b.first.right[0] = 60;
assert.deepEqual([data[1], a.first.left[1], b.again.left[1]], [40, 50, 60]);

// Controls with identical original bytes but illicit backing or split aliases.
function redirect(target, donor) {
  const backing = donor.first.left.buffer;
  target.first.left = new Uint8Array(backing, 0, 3);
  target.first.right = new Uint8Array(backing, 1, 3);
}
data[1] = a.first.left[1] = b.first.left[1] = 8;
redirect(b, a);
result.siblingAlias = observe(b);
redirect(b, sender);
result.senderAlias = observe(b);
const split = copyOwnedValue(sender);
split.again = copyOwnedValue(split.first);
result.split = observe(split);
console.log(JSON.stringify(result));

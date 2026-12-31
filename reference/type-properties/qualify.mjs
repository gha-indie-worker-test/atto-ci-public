// Run explicitly against the reviewed host module path. No guest inference.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const path = resolve(process.argv[2])
const digest = createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(digest, '5808dcda3459dcf559b2fe732c152b5a74b98b012c5d905b6b8d5042b1a0bf47', 'unexpected host reference revision')
const { check, plan } = await import(pathToFileURL(path))

const target = 'native64'
const layout = { layoutChecked: true, target }
const types = {
  Ids: { ...layout, kind: 'array', length: 2, element: 'u32' },
  Pair: { ...layout, kind: 'plain', fields: [['a', 'Ids'], ['b', 'Ids']] },
  Envelope: { ...layout, kind: 'plain', fields: [['payload', 'Pair']] }
}
const properties = ['FixedSize', 'BitwiseCopyable', 'Relocatable',
  'ZeroInitializable', 'TriviallyDestructible']
const cases = [
  ['u32', '11111'], ['NonZeroU32', '11101'], ['UniqueHandle', '10100'],
  ['PinnedHandle', '10000'], ['Unknown', '00000'], ['Envelope', '00000']
]
let count = 0
for (const [element, expected] of cases) {
  types.Ids.element = element
  for (const [index, prop] of properties.entries()) {
    const result = check(types, target, 'Envelope', prop)
    assert.equal(result.proven, expected[index] === '1', element + ' / ' + prop)
    if (!result.proven) assert.deepEqual(result.failure.slice(0, 3), ['payload', 'a', '[]'])
    count++
  }
}
types.Ids.element = 'u32'
const facts = { semantic: true, liveSource: true, freshExclusive: true, aligned: true,
  checkedBounds: true, disjoint: true, effectsPreserved: true,
  actorAuthority: true, tenantAuthority: true }
for (const op of ['copy!', 'copy!!']) {
  for (const [patch, expected] of [
    [{}, 'memcpy'], [{ semantic: false }, 'reject'],
    [{ disjoint: false }, 'semantic'], [{ checkedBounds: false }, 'semantic'],
    [{ actorAuthority: false }, 'semantic'], [{ tenantAuthority: false }, 'semantic'],
    [{ effectsPreserved: false }, 'semantic']
  ]) {
    assert.equal(plan(types, target, 'Envelope', op, { ...facts, ...patch }), expected)
    count++
  }
}
assert.equal(check(types, 'wasm32', 'Envelope', 'FixedSize').proven, false)
console.log(count + 1, 'host checks passed. Guest evidence NOT_EXECUTED.')

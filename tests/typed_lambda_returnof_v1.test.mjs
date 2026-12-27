// Bounded reference semantics only. This model does not parse or execute
// guest code and must never promote backend support.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const m = JSON.parse(readFileSync(new URL('../fixtures/typed-lambda-returnof-v1/manifest.json', import.meta.url), 'utf8'));

test('pin all 36 normative targets without promoting backend execution', () => {
  const bytes = Buffer.from(JSON.stringify(m.normative_document, null, 2) + '\n');
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'), m.normative_source.blob);
  const vectors = m.normative_document.vectors;
  assert.equal(vectors.length, 36);
  assert.equal(new Set(vectors.map(v => v.id)).size, 36);
  assert.equal(vectors.filter(v => v.kind === 'accept').length, 26);
  assert.equal(vectors.filter(v => v.kind === 'reject').length, 10);
  assert.deepEqual(Object.keys(m.backend_status).sort(), ['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm']);
  assert.ok(Object.values(m.backend_status).every(x => x === 'NOT_EXECUTED'));
  assert.equal(m.status,'TARGET_NOT_EXECUTED');
});

// Finite descriptor grammar, not a compiler type system. Nested type identity,
// carriers, borrow markers and ordered parameters are deliberately retained.
const types = ['int','String','void','Task<int>','Option<String>','borrow<int>','Result<int,Error>','(). -> int'];
const styles = ['colon','fat','angle','paren','typed-block'];
function normalize(style, parameters, result, paths) {
  assert.ok(styles.includes(style));
  if (paths.some(p => p !== 'diverge' && p !== result)) throw new Error('result mismatch');
  return { parameters: [...parameters], result };
}
function project(candidates) {
  if (candidates.length !== 1 || candidates[0].kind !== 'callable' || !candidates[0].concrete) throw new Error('unresolved or ambiguous callable');
  return candidates[0].signature.result;
}
test('bounded annotation/result-projection model', () => {
  let admitted = 0, rejected = 0;
  const arities = [[],['int'],['int','bool'],['Unit']];
  for (const parameters of arities) for (const result of types) {
    // Each style is equivalent for valid result paths; this does NOT model
    // body parsing, effects, assignability conversions or real lowering.
    const expected = {parameters, result};
    for (const style of styles) {
      for (const paths of [[result],[result,'diverge'],['diverge'],[result,result]]) {
        const signature = normalize(style,parameters,result,paths);
        assert.deepEqual(signature,expected);
        const candidate = {kind:'callable',concrete:true,signature};
        assert.equal(project([candidate]),result);
        assert.throws(() => project([candidate,candidate]));
        assert.throws(() => project([{...candidate,concrete:false}]));
        admitted++;
      }
      for (const other of types.filter(t => t !== result)) {
        assert.throws(() => normalize(style,parameters,result,[result,other]));
        rejected++;
      }
    }
  }
  assert.equal(admitted,640);
  assert.equal(rejected,1120);
  assert.notDeepEqual(normalize('angle',[],'int',['int']),normalize('angle',['Unit'],'int',['int']));
  assert.throws(() => project([]));
  assert.throws(() => project([{kind:'value',concrete:true,signature:{result:'int'}}]));
});

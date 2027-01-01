import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {selectorCases} from './conditional-return-selector-corpus.mjs';
const [dir, id, ...rest] = process.argv.slice(2);
assert.ok(dir && !rest.length, 'prepare.mjs DIR [POSITIVE_ID]');
const cases = selectorCases();
assert.equal(cases.length,318);
assert.equal(new Set(cases.map(c=>c.id)).size,318);
await mkdir(dir,{recursive:true});
if (id) {
  const row = cases.find(c=>c.id===id && c.expect==='accept');
  assert.ok(row,id);
  await writeFile(join(dir,'case.atto'),row.source);
  await writeFile(join(dir,'expected.txt'),row.expectedReturn+'\n');
} else {
  await writeFile(join(dir,'cases.json'),JSON.stringify(cases));
}

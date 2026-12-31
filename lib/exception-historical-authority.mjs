import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root=new URL('../',import.meta.url);
const path='contracts/execution-context-unwind-v1.json';
const historicalPath='contracts/history/execution-context-unwind-v1-676536b204ba120de8c53469cdae382d35057036.json';
const pin='676536b204ba120de8c53469cdae382d35057036';
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');

// Resolve exactly one previously pinned historical authority; all other pins
// remain exact live-file checks. This is never a receipt or approval mechanism.
export function readExceptionAuthority(ref) {
  const chosen=ref.path===path&&ref.git_blob_sha1===pin?historicalPath:ref.path;
  const bytes=readFileSync(new URL(chosen,root));
  assert.equal(gitBlob(bytes),ref.git_blob_sha1,ref.path);
  if(chosen===historicalPath) {
    checkUnwindExtension(JSON.parse(bytes),JSON.parse(readFileSync(new URL(path,root))));
  }
  return bytes;
}

export function checkUnwindExtension(historical,live) {
  // atto-runtime.wasm was renamed from atto-source.wasm; normalize the live
  // copy back to the historical slug for the extension comparison only.
  live = JSON.parse(JSON.stringify(live).replaceAll('atto-runtime.wasm','atto-source.wasm'));
  for (const key of Object.keys(historical)) {
    if(key!=='cases') assert.deepEqual(live[key],historical[key],key);
  }
  assert.equal(historical.cases.length,15);
  assert.ok(live.cases.length>=historical.cases.length);
  assert.deepEqual(live.cases.slice(0,historical.cases.length),historical.cases);
  assert.equal(new Set(live.cases.map(c=>c.id)).size,live.cases.length);
  for(const c of live.cases){
    assert.deepEqual(Object.keys(c.backend_statuses).sort(),[...historical.backends].sort());
    assert.equal(c.overall_status,'not_executed');
    assert.ok(Object.values(c.backend_statuses).every(s=>s==='not_executed'));
  }
}

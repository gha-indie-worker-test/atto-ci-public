import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, lstatSync, readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const root = new URL('../fixtures/option-result-trap/v7-normalization/', import.meta.url);
const backends = Object.freeze(['java-jvm','java-native-image','dotnet-coreclr',
  'dotnet-native-aot','llvm-native-aot','rust','wasm','javascript','forge',
  'cranelift','hdl','self-hosted-atto','realtime']);
const pins = Object.freeze([
  ['direct-option.atto','ea09278d11359a178684e8179986e38388119b96',{result:42,stdout:'EE'}],
  ['nested-option.atto','e8d2c6954fec200aabcdab38599021b3e3fbc0dc',{result:42}],
  ['existing-result.atto','0b86ad71edcc20f885086ea2561b91a1482b92ed',{result:42}],
  ['old-type-negative.atto','8dc37b2a0675635527a399f074fd3f4cb3a284ff',{semantic_rejection:true,no_artifact:true}],
  ['panic-bypass.atto','29ae54a93d712640025c760e11581ef64ae2f1e4',{runtime_failure:'uncaught_guest_panic',stdout:''}]
].map(([name,sha,outcome])=>Object.freeze([name,sha,Object.freeze(outcome)])));
const blob = bytes => createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const byteLimit = 131072;
function requireBytes(bytes) {
  assert.ok(bytes instanceof Uint8Array && bytes.length>0 && bytes.length<=byteLimit,'invalid source bytes');
}
// Independently pin serialized JSON to reject duplicate-key ambiguity and status rewrites.
export function parsePinnedManifest(bytes) {
  requireBytes(bytes);
  assert.equal(blob(bytes),'aa2e2ece15af76cc81446b87430e4110d1d92463','manifest blob drift');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
export function verifyTrapManifest(manifest, readFixture, fixtureNames) {
  assert.deepEqual(manifest, {
    format:'atto.trap-option-normalization.v7-candidate',spec:'atto-lang/atto-spec#467',
    status:'AUTHORED_NOT_EXECUTED',required_backends:[...backends],
    cases:pins.map(([path,git_blob_sha1,expected])=>({path,git_blob_sha1,expected,status:'NOT_EXECUTED'}))
  },'manifest differs from independently pinned v7 corpus');
  assert.deepEqual([...fixtureNames].sort(),pins.map(row=>row[0]).sort(),'unregistered or missing fixture');
  for (const [name,sha] of pins) {
    const bytes=readFixture(name); requireBytes(bytes);
    assert.equal(blob(bytes),sha,'fixture blob drift: '+name);
  }
  return {source_fixtures_verified:pins.length,target_profiles:backends.length,
    candidate_cells:pins.length*backends.length,guest_executions:0,evidence_kind:'SOURCE_INTEGRITY_ONLY'};
}
// Checkout integrity only, not sandboxing, execution, or an attestation of custody.
function readRegular(name) {
  const path=new URL(name,root), st=lstatSync(path);
  assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size>0&&st.size<=byteLimit,'unsafe fixture file: '+name);
  const bytes=readFileSync(path);
  assert.equal(bytes.length,st.size,'fixture size drift');
  return bytes;
}
export function verifyCheckout() {
  const manifest=parsePinnedManifest(readRegular('manifest.json'));
  return verifyTrapManifest(manifest,readRegular,readdirSync(root).filter(name=>name.endsWith('.atto')));
}
if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  console.log(JSON.stringify(verifyCheckout()));

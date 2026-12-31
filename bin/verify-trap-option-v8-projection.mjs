import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=new URL('../fixtures/option-result-trap/v8-projection/',import.meta.url);
const manifestPin='5a505fbedce316047a8f165746192788b68d6349';
const sourcePin='da2cd34d544fc67a3952b8cf08a8326482c51e6f';
const profiles=Object.freeze(['java-jvm','java-native-image','dotnet-coreclr','dotnet-native-aot','llvm-native-aot','rust','wasm','javascript','forge','cranelift','hdl','self-hosted-atto','realtime']);
const limit=131072;
function blob(bytes) {
  assert.ok(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=limit,'invalid byte carrier');
  return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
}
export function verifyProjection(manifestBytes,sourceBytes,fixtureNames) {
  assert.equal(blob(manifestBytes),manifestPin,'manifest blob drift');
  const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifestBytes));
  assert.deepEqual(manifest,{
    format:'atto.trap-option-status-projection.v8-candidate',spec:'atto-lang/atto-spec#467',status:'AUTHORED_NOT_EXECUTED',
    source:{path:'status-query.atto',git_blob_sha1:sourcePin,expected:{result:42}},
    required_profiles:profiles.map(profile=>({profile,semantic_status:'NOT_EXECUTED',allocation_status:'NOT_VERIFIED'})),
    optimization:{scope:'status-only scalar local Option<int>',requirement:'No intermediate Result or absence Error allocation for qualified native zero-GC profile; original Option placement is independent.',not_claimed:['arbitrary escaping Results','shared error ABI','heap provenance','full compiler refinement']}
  },'manifest semantics drift');
  assert.deepEqual([...fixtureNames].sort(),['status-query.atto'],'unexpected fixture inventory');
  assert.equal(blob(sourceBytes),sourcePin,'source blob drift');
  return {source_fixtures_verified:1,target_profiles:profiles.length,semantic_guest_executions:0,allocation_profiles_verified:0,evidence_kind:'SOURCE_INTEGRITY_ONLY'};
}
function readRegular(name) {
  const path=new URL(name,root),st=lstatSync(path);
  assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size>0&&st.size<=limit,'invalid fixture file');
  const bytes=readFileSync(path);assert.equal(bytes.length,st.size,'file size changed');return bytes;
}
export function verifyCheckout(){
  return verifyProjection(readRegular('manifest.json'),readRegular('status-query.atto'),readdirSync(root).filter(n=>n.endsWith('.atto')));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(verifyCheckout()));

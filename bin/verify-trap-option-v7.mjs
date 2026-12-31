import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=new URL('../fixtures/option-result-trap/v7/',import.meta.url);
// Independent literal byte pin, not an expectation derived from checkout input.
const pinnedManifest="{\n  \"format\": \"atto.trap-option-normalize-preserve.v7-candidate\",\n  \"spec\": \"atto-lang/atto-spec#468\",\n  \"status\": \"AUTHORED_NOT_EXECUTED\",\n  \"required_backends\": [\n    \"java-jvm\",\n    \"java-native-image\",\n    \"dotnet-coreclr\",\n    \"dotnet-native-aot\",\n    \"llvm-native-aot\",\n    \"rust\",\n    \"wasm\",\n    \"javascript\",\n    \"forge\",\n    \"cranelift\",\n    \"hdl\",\n    \"self-hosted-atto\",\n    \"realtime\"\n  ],\n  \"cases\": [\n    {\n      \"path\": \"evaluate-once.atto\",\n      \"git_blob_sha1\": \"78ac7ca28d09535048b03a11afa1f61808321f17\",\n      \"expected\": {\n        \"result\": 42,\n        \"stdout\": \"XXXX\"\n      }\n    },\n    {\n      \"path\": \"normalize-option.atto\",\n      \"git_blob_sha1\": \"608bc6683840c03aa48f0cc1ab024f60a88fa3bd\",\n      \"expected\": {\n        \"result\": 42\n      }\n    },\n    {\n      \"path\": \"one-layer-only.atto\",\n      \"git_blob_sha1\": \"09889a989dcf2157aaa74631579c53ffc620c73d\",\n      \"expected\": {\n        \"result\": 42\n      }\n    },\n    {\n      \"path\": \"ordinary-throw.atto\",\n      \"git_blob_sha1\": \"9629d71bd06f88e981af1bd3540e1e5c1b09dd1e\",\n      \"expected\": {\n        \"result\": 42\n      }\n    },\n    {\n      \"path\": \"panic-bypass-normalize.atto\",\n      \"git_blob_sha1\": \"095374f07143ce0803ca931d5944c0dae5dfeb5d\",\n      \"expected\": {\n        \"runtime_failure\": \"uncaught_guest_panic\"\n      }\n    },\n    {\n      \"path\": \"panic-bypass-preserve.atto\",\n      \"git_blob_sha1\": \"6099b7dcfc1f836e035645d6d68fc01db667088e\",\n      \"expected\": {\n        \"runtime_failure\": \"uncaught_guest_panic\"\n      }\n    },\n    {\n      \"path\": \"preserve-option.atto\",\n      \"git_blob_sha1\": \"76e13c39ef1987c17030c44fd0863e5e374763c8\",\n      \"expected\": {\n        \"result\": 42\n      }\n    },\n    {\n      \"path\": \"propagation.atto\",\n      \"git_blob_sha1\": \"3d221f0f313b08ddcc2c226d94c72ea9a3ab11ae\",\n      \"expected\": {\n        \"result\": 42\n      }\n    },\n    {\n      \"path\": \"reject-missing-separator.atto\",\n      \"git_blob_sha1\": \"bdf90eeebc01a513c2f5ace81a3dcca2d9f23114\",\n      \"expected\": {\n        \"compile_failure\": \"syntax\",\n        \"artifact\": false\n      }\n    },\n    {\n      \"path\": \"reject-normalized-as-option.atto\",\n      \"git_blob_sha1\": \"8e56fc89b719aa4aa437a9efca2217d75666d23a\",\n      \"expected\": {\n        \"compile_failure\": \"type_mismatch\",\n        \"artifact\": false\n      }\n    },\n    {\n      \"path\": \"reject-parenthesis-separator.atto\",\n      \"git_blob_sha1\": \"1aa0e85da72f1f8f4e5bf43d71234b0628fea25f\",\n      \"expected\": {\n        \"compile_failure\": \"syntax\",\n        \"artifact\": false\n      }\n    },\n    {\n      \"path\": \"reject-preserved-as-scalar.atto\",\n      \"git_blob_sha1\": \"b60b9cda1a1fbe239a125c2cfc40a03ed4b496c5\",\n      \"expected\": {\n        \"compile_failure\": \"type_mismatch\",\n        \"artifact\": false\n      }\n    },\n    {\n      \"path\": \"reject-split-suffix.atto\",\n      \"git_blob_sha1\": \"0411cebbb1e4805cbc69b299c218e493c1374ce6\",\n      \"expected\": {\n        \"compile_failure\": \"syntax\",\n        \"artifact\": false\n      }\n    },\n    {\n      \"path\": \"result-option.atto\",\n      \"git_blob_sha1\": \"6e4dab9160c8b556a60d50ceb4fa47d50d41b404\",\n      \"expected\": {\n        \"result\": 42\n      }\n    }\n  ]\n}\n";
const expected=JSON.parse(pinnedManifest);
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export function verify(manifestBytes,readFixture,names) {
  assert.ok(manifestBytes instanceof Uint8Array,'manifest bytes required');
  assert.deepEqual(Buffer.from(manifestBytes),Buffer.from(pinnedManifest),'manifest drift');
  assert.deepEqual([...names].sort(),expected.cases.map(c=>c.path).sort(),'fixture set drift');
  for(const c of expected.cases) {
    const bytes=readFixture(c.path);
    assert.ok(bytes instanceof Uint8Array && bytes.length>0 && bytes.length<=131072,'invalid fixture bytes');
    assert.equal(blob(bytes),c.git_blob_sha1,'fixture drift: '+c.path);
  }
  return {source_fixtures_verified:expected.cases.length,target_profiles:expected.required_backends.length,candidate_cells:expected.cases.length*expected.required_backends.length,guest_executions:0,evidence_kind:'SOURCE_INTEGRITY_ONLY'};
}
function regular(name) {
  const p=new URL(name,root),s=lstatSync(p);
  assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=131072,'unsafe fixture');
  const b=readFileSync(p);assert.equal(b.length,s.size,'size drift');return b;
}
export function checkout(){return verify(regular('manifest.json'),regular,readdirSync(root).filter(x=>x.endsWith('.atto')));}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) console.log(JSON.stringify(checkout()));

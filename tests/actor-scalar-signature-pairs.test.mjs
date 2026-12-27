import test from "node:test";
import assert from "node:assert/strict";
import { generateActorSignaturePairs } from "../scripts/generate-actor-scalar-signature-pairs.mjs";
test("portable scalar signature pair corpus is complete, unique, deterministic and metadata-only",()=>{
 const vectors=generateActorSignaturePairs();
 assert.equal(vectors.length,3969);
 assert.equal(new Set(vectors.map(v=>v.id)).size,3969);
 assert.deepEqual(vectors,generateActorSignaturePairs());
 assert.equal(vectors.filter(v=>v.expect==="accept_metadata_only").length,63);
 assert.equal(vectors.filter(v=>v.expect==="reject").length,3906);
 for(const v of vectors){
  assert.equal(v.bodyCertified,false);
  assert.equal(v.runtimeAuthority,false);
  assert.match(v.sourceUnits["src/actor.atto"],/declare pub actor Worker/);
  const same=JSON.stringify(v.required)===JSON.stringify(v.actual);
  assert.equal(v.expect==="accept_metadata_only",same,v.id);
 }
 const zero=vectors.filter(v=>v.required.args.length===0&&v.actual.args.length===0);
 assert.equal(zero.length,9);
 assert.equal(zero.filter(v=>v.expect==="accept_metadata_only").length,3);
});

import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const m=JSON.parse(readFileSync('contracts/v2/nominal-return-first-v2.json','utf8'));
assert.equal(m.status,'CANDIDATE_NOT_EXECUTED');
assert.equal(m.cases.length,55);
assert.equal(new Set(m.cases.map(c=>c.id)).size,55);
let positives=0,negatives=0;
for(const c of m.cases){
 assert.match(c.path,/^fixtures\/nominal-return-first-v2\/[a-z-]+\.atto$/);
 const b=readFileSync(c.path);
 const h=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 assert.equal(h,c.git_blob_sha,c.id);
 assert.equal(Object.keys(c.backend_status).length,8);
 assert(Object.values(c.backend_status).every(s=>s==='NOT_EXECUTED'));
 if(c.kind==='positive'){positives++;assert.equal(c.value,42);assert.equal(c.negative_no_artifact,false);}
 else{negatives++;assert.equal(c.expect,'diagnostic');assert.equal(c.negative_no_artifact,true);}
}
assert.equal(positives,41);assert.equal(negatives,14);
console.log(JSON.stringify({fixtureIntegrity:55,positiveCandidates:positives,negativeCandidates:negatives,guestExecuted:0}));

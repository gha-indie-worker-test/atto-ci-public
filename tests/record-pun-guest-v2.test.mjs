import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const m=JSON.parse(readFileSync('contracts/record-pun-guest-v2.json','utf8'));
assert.equal(m.status,'TARGET_NOT_EXECUTED');
assert.equal(m.vectors.length,31);
assert.equal(new Set(m.vectors.map(v=>v.id)).size,31);
let positive=0,negative=0;
for(const v of m.vectors){
 assert.match(v.path,/^fixtures\/record-pun\/v2\/[a-z-]+\.atto$/);
 const b=readFileSync(v.path);
 assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),v.git_blob_sha);
 assert.equal(Object.keys(v.backends).length,8);
 assert(Object.values(v.backends).every(s=>s==='NOT_EXECUTED'));
 if(v.kind==='accept'){positive++;assert.equal(v.expected.exit,42);}else{assert.equal(v.kind,'reject');negative++;assert.equal(v.expected.no_artifact,true);assert.ok(v.expected.diagnostic_family);}
}
assert.equal(positive,17);assert.equal(negative,14);
console.log(JSON.stringify({integrity:31,positive,negative,backendCases:248,guestExecuted:0}));

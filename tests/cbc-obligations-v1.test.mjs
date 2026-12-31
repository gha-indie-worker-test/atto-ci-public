import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const r=JSON.parse(readFileSync(new URL('../contracts/cbc-obligations-v1.json',import.meta.url)));
function valid(r){
 if(!r||!Array.isArray(r.obligations)||!Array.isArray(r.existingFixturePairs)||r.obligations.length!==8||r.existingFixturePairs.length!==2)return false;
 const all=[...r.obligations,...r.existingFixturePairs];
 return r.version===1&&r.status==='TARGET_NOT_EXECUTED'&&all.every(x=>x&&typeof x.id==='string'&&x.status==='TARGET_NOT_EXECUTED')&&new Set(all.map(x=>x.id)).size===all.length&&r.obligations.every(x=>typeof x.positive==='string'&&x.positive.length>0&&typeof x.negative==='string'&&x.negative.length>0)&&r.existingFixturePairs.every(x=>x.positive&&x.negative&&x.positive.kind==='value'&&['compile_reject','error'].includes(x.negative.kind)&&typeof x.negative.reason==='string'&&[x.positive,x.negative].every(f=>/^fixtures\/[a-z0-9-]+\/[a-z0-9-]+\.atto$/.test(f.path)&&/^[a-f0-9]{40}$/.test(f.blob)));
}
function gitBlob(bytes){return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');}
test('eight targets and two distinct paired guest controls',()=>{assert.equal(valid(r),true);assert.equal(r.existingFixturePairs[0].negative.kind,'compile_reject');assert.equal(r.existingFixturePairs[1].negative.kind,'error');});
test('reject duplicate, forged pass, missing, malformed and unpaired targets',()=>{for(const mutate of [r=>r.obligations[1].id=r.obligations[0].id,r=>r.obligations[0].status='PASS',r=>r.existingFixturePairs[0].negative.kind='value',r=>r.existingFixturePairs[0].negative.path='../escape',r=>delete r.obligations[0].negative,r=>delete r.obligations,r=>delete r.existingFixturePairs[0].positive,r=>r.obligations.pop()]){const copy=structuredClone(r);mutate(copy);assert.equal(valid(copy),false);}});
test('mandatory exact fixture blob check',()=>{for(const pair of r.existingFixturePairs)for(const f of [pair.positive,pair.negative])assert.equal(gitBlob(readFileSync(new URL('../'+f.path,import.meta.url))),f.blob,f.path);});

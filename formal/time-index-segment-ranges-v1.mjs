const dir=new URL('../fixtures/time-index-segment-ranges-v1/',import.meta.url);
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const parts=['kernels.atto','main-suffix.atto','vectors.json'].map(p=>readFileSync(new URL(p,dir)));
const pins=["ac42f42d1634beb4285401be496049d517d64285","dcd0675dff714755c487e1c3ef970014c69c8a92","3d1faa940a5dd869e105dae1cdea8e63271d2794"];
for(let i=0;i<3;i++)assert.equal(createHash('sha1').update('blob '+parts[i].length+'\0').update(parts[i]).digest('hex'),pins[i]);
const P=1n<<62n;
function oracle(b,n,l,r){
 let p=1n;while(p<b&&p<=P)p*=2n;
 const valid=b>=1n&&b<=P&&p===b&&n>=0n&&n<=b&&l>=0n&&l<=r&&r<=n;
 return {valid,first:valid&&l<r?String(b+l):null,last:valid&&l<r?String(b+r-1n):null};
}
const vectors=JSON.parse(parts[2]);
assert.equal(vectors.length,21);
for(const v of vectors)assert.deepEqual({valid:v.valid,first:v.first,last:v.last},oracle(...v.args.map(BigInt)));
assert.equal(new Set(vectors.map(v=>v.args.join(','))).size,21);
assert.equal((parts[1].toString().match(/then return [0-9]+;/g)||[]).length,63);
console.log('ATTO_SEGMENT_RANGE_REFERENCE_PASS cases=63 (not compiled guest)');

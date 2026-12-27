import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../contracts/time-index-partition-guest-v1/'+p,import.meta.url));
const raw=read('kernels.atto'),suffix=read('main-suffix.atto').toString(),v=JSON.parse(read('vectors.json'));
const MIN=-(1n<<63n),MAX=(1n<<63n)-1n;
const lit=x=>x===String(MIN)?'(0 - 9223372036854775807 - 1)':String(x);
function oracle(c){
 const a=c.args.map(x=>typeof x==='boolean'?x:BigInt(x));
 if(c.name==='time_partition_advance_right'){const [t,q,u]=a;return t<q||(u&&t===q);}
 const [n,l,h,r]=a;
 if(!(n>=0n&&l>=0n&&l<h&&h<=n))return null;
 const m=(l+h)/2n;
 if(c.name==='time_partition_next_lo')return String(r?m+1n:l);
 if(c.name==='time_partition_next_hi')return String(r?h:m);
 throw Error(c.name);
}
test('host fixture identity and independent partition oracle',()=>{
 assert.equal(v.scope,'TARGET_ONLY');assert.equal(v.kernelBlob,'415451eaf15409a43d06e7150385ae6737ce6477');assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),v.kernelBlob);
 assert.equal(v.expectedResult,100);assert.equal(v.cases.length,45);assert.equal(new Set(v.cases.map(c=>c.name+':'+c.args.join(','))).size,45);
 for(const [i,c] of v.cases.entries()){
  assert.ok(c.args.every(x=>typeof x==='boolean'||(/^-?(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)>=MIN&&BigInt(x)<=MAX)));
  const e=oracle(c);assert.equal(c.expected,e);
  const call=c.name+'('+c.args.map(lit).join(', ')+')';
  const cond=typeof e==='boolean'?call+' eq '+String(!e):e===null?'part_none('+call+') eq false':'part_some('+call+', '+lit(e)+') eq false';
  assert.ok(suffix.includes('  if '+cond+' then return '+(i+1)+'; fi\n'));
 }
 assert.equal((suffix.match(/then return [0-9]+; fi/g)||[]).length,45);assert.match(suffix,/return 100;\n}\n$/);
});

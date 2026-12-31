import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../contracts/time-index-rank4-v1/'+p,import.meta.url));
const raw=read('kernels.atto'),suffix=read('main-suffix.atto').toString(),v=JSON.parse(read('vectors.json'));
const MIN=-(1n<<63n),MAX=(1n<<63n)-1n;
const lit=x=>x===String(MIN)?'(0 - 9223372036854775807 - 1)':String(x);
test('rank4 target identity and independent linear oracle',()=>{
 assert.equal(v.scope,'TARGET_ONLY');assert.equal(v.kernelBlob,'ac647b29a84f60d2214ee0a51124b74013bb5f96');assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),v.kernelBlob);assert.equal(v.expectedResult,100);assert.equal(v.cases.length,66);
 assert.equal(new Set(v.cases.map(c=>c.args.join(','))).size,66);
 for(const [i,c] of v.cases.entries()){
  assert.equal(c.args.length,7);assert.equal(typeof c.args[6],'boolean');assert.ok(c.args.slice(0,6).every(x=>/^-?(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)>=MIN&&BigInt(x)<=MAX));
  const [n,a,b,d,e,q]=c.args.slice(0,6).map(BigInt),upper=c.args[6];
  const slots=[a,b,d,e],active=n>=0n&&n<=4n?slots.slice(0,Number(n)):null;
  const expected=active===null||active.some((x,j)=>j>0&&x<active[j-1])?null:String(active.filter(x=>x<q||(upper&&x===q)).length);
  assert.equal(c.expected,expected);const call='time_rank4('+c.args.map(lit).join(', ')+')';const cond=expected===null?'rank4_none('+call+')':'rank4_some('+call+', '+expected+')';assert.ok(suffix.includes('  if '+cond+' eq false then return '+(i+1)+'; fi\n'));
 }
 assert.equal((suffix.match(/then return [0-9]+; fi/g)||[]).length,66);assert.match(suffix,/return 100;\n}\n$/);
});

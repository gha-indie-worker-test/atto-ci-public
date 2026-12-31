import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../contracts/time-index-positions-guest-v1/'+p,import.meta.url));
const raw=read('kernels.atto'),suffix=read('main-suffix.atto').toString(),v=JSON.parse(read('vectors.json'));
const min=-(1n<<63n),max=(1n<<63n)-1n;
const lit=s=>s===String(min)?'(0 - 9223372036854775807 - 1)':s;
function oracle(name,args){let [n,a,b,c]=args;switch(name){
case 'time_floor_position':return a>0n&&a<=n?a-1n:null;
case 'time_ceil_position':return a>=0n&&a<n?a:null;
case 'time_range_count':return a>=0n&&a<=b&&b<=n?b-a:null;
case 'time_insert_destination':return a>=0n&&a<n&&b>=0n&&b<=a&&c>=0n&&c<a?c+BigInt(c>=b):null;
case 'time_delete_destination':return a>=0n&&a<n&&b>=0n&&b<n&&b!==a?b-BigInt(b>a):null;
default:throw Error(name);}}
test('exact source and portable boundary vector integrity (host only)',()=>{
assert.equal(v.scope,'TARGET_ONLY');assert.equal(v.kernelBlob,'34af7e95f62fb5f8ccb8c764858e6e81b9980a1f');assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),v.kernelBlob);
assert.equal(v.expectedResult,100);assert.equal(v.cases.length,45);
assert.equal(new Set(v.cases.map(c=>c.name+':'+c.args.join(','))).size,45);
for(const [i,c] of v.cases.entries()){assert.ok(c.args.every(x=>/^-?(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)>=min&&BigInt(x)<=max));const e=oracle(c.name,c.args.map(BigInt));assert.equal(e===null?null:String(e),c.expected);const call=c.name+'('+c.args.map(lit).join(', ')+')';const cond=e===null?'pos_none('+call+')':'pos_some('+call+', '+lit(c.expected)+')';assert.ok(suffix.includes('  if '+cond+' eq false then return '+(i+1)+'; fi\n'));}assert.equal((suffix.match(/then return [0-9]+; fi/g)||[]).length,45);assert.match(suffix,/return 100;\n}\n$/);
});

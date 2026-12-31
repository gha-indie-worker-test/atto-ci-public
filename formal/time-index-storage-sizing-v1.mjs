import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../fixtures/time-index-storage-sizing-v1/',import.meta.url);
const parts=['kernels.atto','main-suffix.atto','vectors.json'].map(p=>readFileSync(new URL(p,dir)));
const pins=["b7199b4b467ec79c6eb74a25d7b4f79a948a2da1","d23353076a103c231a81f83e7ade4c266b5c2ba5","ea67ab9993576def455cddf0837c3b20a852f78c"];
for(let i=0;i<3;i++)assert.equal(createHash('sha1').update('blob '+parts[i].length+'\0').update(parts[i]).digest('hex'),pins[i]);
function oracle(fn,args){const [a,b,c]=args.map(BigInt);let result=null;if(fn==='fenwick_storage_bytes'){if(a>=0n&&a*8n<=b)result=a*8n;}else if(fn==='segment_storage_bytes'){let p=1n;while(p<a&&p<=1n<<62n)p*=2n;if(a===p&&p<=1n<<62n&&(p*2n-1n)*8n<=b)result=(p*2n-1n)*8n;}else if(fn==='tree_storage_offset'){if(a>=0n&&b>0n&&b<=a&&a*8n<=c)result=(b-1n)*8n;}else throw Error(fn);return result===null?null:String(result);}
const rows=JSON.parse(parts[2]);assert.equal(rows.length,34);for(const r of rows)assert.equal(oracle(r.fn,r.args),r.expected);assert.equal((parts[1].toString().match(/then return [0-9]+;/g)||[]).length,34);
console.log('ATTO_STORAGE_SIZING_REFERENCE_PASS cases=34 (not compiled guest)');

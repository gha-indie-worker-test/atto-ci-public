// Independent whole-input oracle; deliberately not a streaming algorithm.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export function oracle(bytes, limit) {
  const result=[];
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  let start=0;
  for(let i=0;i<=bytes.length;i++) {
    const lf=i<bytes.length&&bytes[i]===10;
    if(!lf&&i!==bytes.length)continue;
    if(!lf&&i===start)break;
    const end=lf&&i>start&&bytes[i-1]===13?i-1:i;
    if(end-start>limit)return [...result,'!RECORD_QUOTA'];
    try { result.push(['record',decoder.decode(bytes.slice(start,end))]); }
    catch { return [...result,'!INVALID_UTF8']; }
    start=i+1;
  }
  return [...result,'!EOF'];
}
export async function verify(Provider) {
  const alphabet=[0,10,13,65,0xc2,0xa2,0xff];
  let cases=0;
  async function* partition(bytes,mask) {
    let start=0;
    yield new Uint8Array();
    for(let i=1;i<bytes.length;i++)if(mask&(1<<(i-1))) {
      yield bytes.slice(start,i);start=i;
    }
    yield bytes.slice(start);
  }
  async function check(bytes) {
    for(let limit=1;limit<=3;limit++) {
      const expected=oracle(bytes,limit);
      for(let mask=0;mask<(1<<Math.max(0,bytes.length-1));mask++) {
        const p=new Provider(partition(bytes,mask),limit);
        const actual=[];
        for(let n=0;n<=bytes.length+1;n++) {
          try {
            const v=await p.read();
            if(v===null){actual.push('!EOF');assert.equal(await p.read(),null);break;}
            actual.push(['record',v]);
          } catch(e) {
            actual.push('!'+e.code);await assert.rejects(p.read(),{code:e.code});break;
          }
        }
        assert.deepEqual(actual,expected,JSON.stringify({bytes:[...bytes],limit,mask}));
        cases++;
      }
    }
  }
  async function walk(prefix,remaining) {
    await check(Uint8Array.from(prefix));
    if(remaining)for(const b of alphabet)await walk([...prefix,b],remaining-1);
  }
  await walk([],4);
  console.log('PASS bounded framing refinement: '+cases+' exact partition/limit cases');
  return cases;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if(process.argv.length<3)throw new Error('provide implementation module path');
  for(const path of process.argv.slice(2))await verify((await import(pathToFileURL(resolve(path)))).StdinLineProvider);
}

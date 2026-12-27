import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const rows=readFileSync(new URL('../fixtures/exact-conversion-boundary-v1.tsv',import.meta.url),'utf8').trim().split('\n').filter(x=>!x.startsWith('#')).map(x=>x.split('\t'));
const cap=1n<<256n,min=-(1n<<63n),max=(1n<<63n)-1n;
function scale(s){
  let n=1n,d=1n;
  for(const step of s==='1'?[]:s.split(',')){
    assert.match(step,/^[*/][1-9][0-9]*$/);
    const f=BigInt(step.slice(1));assert.ok(f<=max);
    if(step[0]==='*')n*=f;else d*=f;
    let a=n,b=d;while(b){[a,b]=[b,a%b];}n/=a;d/=a;
    if(n>=cap||d>=cap)return null;
  }
  return [n,d];
}
test('exact conversion boundary corpus: every independent rational outcome',()=>{
  assert.equal(rows.length,28);assert.equal(new Set(rows.map(r=>r[0])).size,28);
  const kinds={value:0,inexact:0,range:0,limit:0};
  for(const row of rows){
    assert.equal(row.length,6);const [id,input,ss,ts,kind,want]=row;
    const x=BigInt(input);assert.ok(x>=min&&x<=max);
    const s=scale(ss),t=scale(ts);let actual,number='-';
    if(!s||!t)actual='limit';
    else {
      const numerator=x*s[0]*t[1],denominator=s[1]*t[0];
      const q=numerator/denominator,r=numerator%denominator;
      if(r!==0n)actual='inexact';
      else if(q<min||q>max)actual='range';
      else {actual='value';number=String(q);}
    }
    assert.deepEqual([actual,number],[kind,want],id);kinds[kind]++;
  }
  assert.deepEqual(kinds,{"value":18,"inexact":4,"range":4,"limit":2});
});

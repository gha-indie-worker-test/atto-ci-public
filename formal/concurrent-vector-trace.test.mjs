import assert from 'node:assert/strict';
import fs from 'node:fs';
// Independent bounded interleaving grammar for two physically backed owners.
function verify(rows,a,b,mode){
 let i=0,peer=[a,b],subject=[0,0],live={s:[0,0],p:[0,0]},checkpoints=0,sa=0,sf=0,pa=0,pf=0,denied=0;
 const total=()=>peer.map((x,j)=>x+subject[j]);
 function read(tag,p,n,usage=total()){
  assert.deepEqual(rows[i++],[tag,p,n,...usage]);
  const owner=tag.startsWith('p')?'p':'s',kind=tag.replace(/^p/,'');
  if(kind==='A'){assert.equal(live[owner][p],0);live[owner][p]=n;if(owner==='s')sa++;else pa++;}
  if(kind==='B'||kind==='F')assert.equal(live[owner][p],n);
  if(kind==='F'){live[owner][p]=0;if(owner==='s')sf++;else pf++;}
  for(let j=0;j<2;j++){assert(live.s[j]<=subject[j]);assert(live.p[j]<=peer[j]);assert(usage[j]<=[a+9,b+17][j]);}
 }
 function openPeer(){for(let p=0;p<2;p++)read('pA',p,peer[p]);read('pE',0,0);}
 function closePeer(){for(let p=0;p<2;p++){read('pB',p,peer[p]);read('pF',p,peer[p]);}peer=[0,0];}
 function checkpoint(p,n){read('H',p,n);closePeer();read('pD',0,0);const high=checkpoints%2===0?1:0;peer=[a+high,b+high];openPeer();read('N',0,0);denied+=2;read('J',p,n);checkpoints++;}
 openPeer();subject=[8,16];checkpoint(0,8);
 if(mode===1)read('X',0,8);
 else {read('A',0,8);checkpoint(1,16);if(mode===2)read('X',1,16);else read('A',1,16);}
 if(mode===0)read('E',0,1);
 if(mode!==1){checkpoint(0,8);read('B',0,8);read('F',0,8);checkpoint(0,8);}
 if(mode===0){checkpoint(1,16);read('B',1,16);read('F',1,16);checkpoint(1,16);}
 subject=[0,0];if(mode!==0)read('E',0,0);read('D',0,0);closePeer();read('S',0,0);
 assert.equal(i,rows.length);assert.deepEqual(live,{s:[0,0],p:[0,0]});return {checkpoints,sa,sf,pa,pf,denied};
}
let cases=0,tot={checkpoints:0,sa:0,sf:0,pa:0,pf:0,denied:0},negative=0,rows=null,key;
const num=s=>{assert(/^(0|[1-9][0-9]*)$/.test(s));const n=Number(s);assert(Number.isSafeInteger(n));return n;};
for(const line of fs.readFileSync(process.argv[2],'utf8').trimEnd().split('\n')){
 const [tag,...v]=line.split(' '),n=v.map(num);
 if(tag==='C'){assert.equal(rows,null);assert.deepEqual(n,[1+Math.floor(cases/24),1+Math.floor(cases/3)%8,cases%3]);key=n;rows=[];continue;}
 assert(rows);assert.equal(n.length,4);rows.push([tag,...n]);
 if(tag==='S'){
  const r=verify(rows,...key);for(const k of Object.keys(tot))tot[k]+=r[k];cases++;
  for(const change of [x=>x.splice(x.findIndex(e=>e[0]==='pF'),1),x=>x.splice(0,0,[...x[0]]),x=>x.find(e=>e[0]==='H')[3]--,x=>x.find(e=>e[0]==='pD')[4]++,x=>x.find(e=>e[0]==='J')[2]++,x=>x.find(e=>e[0]==='N')[3]++,x=>x.at(-1)[4]++,x=>{const j=x.findIndex(e=>e[0]==='X'||e[0]==='A');x[j][0]='F';}]){const bad=structuredClone(rows);change(bad);assert.throws(()=>verify(bad,...key));negative++;}
  rows=null;
 }
}
assert.equal(rows,null);assert.deepEqual({cases,...tot,negative},{cases:192,checkpoints:704,sa:192,sf:192,pa:1792,pf:1792,denied:1408,negative:1536});
console.log('CONCURRENT_VECTOR_PASS '+JSON.stringify({cases,...tot,negative}));

import { readFileSync } from "node:fs";

function verifyCorpus(corpus){
 const known=new Set(["CLASS","STRUCT","CLOSURE","CAPTURE_CELL"]),bits=[1,2,4,8,16,32,64];
 if(corpus.format!=="atto-escape-graph-fixtures-v1-proposed"||!Array.isArray(corpus.fixtures)||corpus.fixtures.length>1024)throw Error("bad corpus");
 const names=new Set();let nodes=0;
 for(const f of corpus.fixtures){
  if(typeof f.id!=="string"||!f.id||names.has(f.id))throw Error("bad id");names.add(f.id);
  if(!Array.isArray(f.kinds)||f.kinds.length>128||f.kinds.some(k=>!known.has(k))||typeof f.partial!=="boolean")throw Error("bad node inventory");
  const n=f.kinds.length;nodes+=n;const valid=i=>Number.isInteger(i)&&i>=0&&i<n;
  if(!Array.isArray(f.edges)||f.edges.length>16384||f.edges.some(e=>!Array.isArray(e)||e.length!==2||!valid(e[0])||!valid(e[1])))throw Error("bad edge");
  if(!Array.isArray(f.roots)||f.roots.length>16384||f.roots.some(e=>!Array.isArray(e)||e.length!==2||!valid(e[0])||!bits.includes(e[1])))throw Error("bad root");
  if(!Array.isArray(f.expected)||f.expected.length!==n||f.expected.some(v=>!Number.isInteger(v)||v<0||v>127))throw Error("bad expected mask");
  const reach=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j));
  for(const [a,b] of f.edges)reach[a][b]=true;
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)reach[i][j]||=reach[i][k]&&reach[k][j];
  for(let j=0;j<n;j++){
   let mask=f.partial?32:0;
   for(const [i,b] of f.roots)if(reach[i][j])mask|=b;
   if(mask!==f.expected[j])throw Error("mask mismatch "+f.id);
  }
 }
 return {fixtures:names.size,nodes};
}

function checkNegativeControls(corpus){
 const mutations=[
  c=>c.fixtures[0].edges.push([0,999]),
  c=>c.fixtures[0].roots.push([0,3]),
  c=>c.fixtures[0].kinds[0]="UNKNOWN_KIND",
  c=>c.fixtures[0].expected[0]=0,
  c=>c.fixtures[0].partial=true,
  c=>c.fixtures[1].id=c.fixtures[0].id,
  c=>c.fixtures[0].roots.push([0,128]),
  c=>c.fixtures[0].edges.push([-1,0]),
  c=>c.fixtures[0].partial="false",
 ];
 for(const mutate of mutations){const c=JSON.parse(JSON.stringify(corpus));mutate(c);let failed=false;try{verifyCorpus(c)}catch{failed=true}if(!failed)throw Error("negative control accepted")}
 return mutations.length;
}

const corpus=JSON.parse(readFileSync(new URL("./escape-graph-parity-fixtures-v1.json", import.meta.url),"utf8"));
const result=verifyCorpus(corpus);
const negatives=checkNegativeControls(corpus);
console.log(JSON.stringify({...result,negative_controls:negatives}));

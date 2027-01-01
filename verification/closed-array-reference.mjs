// Source-independent bounded reference; NOT compiler execution.
import assert from 'node:assert/strict';
const lo=-(1n<<63n),hi=(1n<<63n)-1n,D=[lo,-1n,0n,1n,42n,hi];
const arrays=[];
function gen(n,a=[]){if(n===0){arrays.push(a);return}for(const x of D)gen(n-1,[...a,x]);}
for(let n=0;n<=3;n++)gen(n);
for(let n=4;n<=8;n++)for(let i=0;i<D.length;i++)arrays.push(Array.from({length:n},(_,j)=>D[(i+j)%D.length]));
const indices=[lo,-9n,-1n,...Array.from({length:10},(_,i)=>BigInt(i)),hi];
const ref=(a,i)=>i>=0n&&i<BigInt(a.length)?[true,a[Number(i)]]:[false,0n];
const lower=(a,i)=>{let v=0n;for(let k=0;k<a.length;k++)if(i===BigInt(k))v=a[k];return [i>=0n&&i<BigInt(a.length),v]};
const dif=(a,b)=>a[0]!==b[0]||a[1]!==b[1];
let count=0;const mutants=[0,0,0,0];
for(const a of arrays)for(const i of indices){
 const want=ref(a,i),got=lower(a,i);assert.deepEqual(got,want);
 const [p,v]=want;
 const bad=[[p&&v!==0n,v],i<0n&&i>=-BigInt(a.length)?[true,a[a.length+Number(i)]]:want,i===BigInt(a.length)?[true,0n]:want,ref(a,BigInt.asIntN(32,i))];
 for(let m=0;m<4;m++)mutants[m]+=Number(dif(want,bad[m]));
 count++;
}
assert(mutants.every(n=>n>0));
console.log(JSON.stringify({arrays:arrays.length,checks:count,mutants}));

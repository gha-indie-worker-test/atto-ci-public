// Reference only: a closed three-by-three projection of trusted compiler
// correspondence evidence. 0 = NO, 1 = YES, 2 = UNKNOWN. No source or runtime
// occurrence proof; absent coverage is not negative evidence.
const N=3, pow=3**(N*N);
function candidates(matrix, pinMatches=true, fault=""){
 if(!pinMatches&&fault!=="ignore-pin")return [];
 const out=[];
 for(let i=0;i<N;i++)for(let j=0;j<N;j++){
  if(matrix[i*N+j]!==1)continue;
  const blocks=v=>fault==="ignore-unknown"?v===1:v!==0;
  if(matrix.some((v,k)=>Math.floor(k/N)===i&&k%N!==j&&blocks(v)))continue;
  if(fault!=="ignore-reverse"&&matrix.some((v,k)=>k%N===j&&Math.floor(k/N)!==i&&blocks(v)))continue;
  out.push(i*N+j);
 }
 return out;
}
// Independent oracle: all completions of unresolved evidence, not merely
// the known graph. A candidate must be a known edge and isolated at BOTH
// endpoints in every completion. Never turn a possible edge into a fact.
function oracle(matrix){
 let certain=matrix.map((v,i)=>v===1?i:-1).filter(i=>i>=0);
 const unknown=matrix.map((v,i)=>v===2?i:-1).filter(i=>i>=0);
 let completions=0;
 for(let mask=0;mask<(1<<unknown.length);mask++){
  let edges=matrix.map(v=>v===1);
  unknown.forEach((i,b)=>edges[i]=Boolean(mask&(1<<b)));
  const rows=Array(N).fill(0),cols=Array(N).fill(0);
  edges.forEach((v,k)=>{if(v){rows[Math.floor(k/N)]++;cols[k%N]++;}});
  certain=certain.filter(k=>edges[k]&&rows[Math.floor(k/N)]===1&&cols[k%N]===1);
  completions++;
 }
 return {certain,completions};
}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
let matrices=0,completions=0,queries=0,certain=0,nonempty=0;
const mutants={"ignore-pin":0,"ignore-unknown":0,"ignore-reverse":0};
for(let mask=0;mask<pow;mask++){
 let x=mask,matrix=[];
 for(let k=0;k<N*N;k++){matrix.push(x%3);x=Math.floor(x/3);}
 const o=oracle(matrix),got=candidates(matrix);
 if(!eq(got,o.certain))throw Error("oracle disagreement "+mask);
 if(new Set(got.map(k=>Math.floor(k/N))).size!==got.length||new Set(got.map(k=>k%N)).size!==got.length)throw Error("noninjective");
 // All independent identity fields must match. Four abstract dimensions:
 // compiler, source, guest, declaration graph. Not a digest collision proof.
 for(let pins=0;pins<16;pins++){
  const want=pins===0?o.certain:[];
  if(!eq(candidates(matrix,pins===0),want))throw Error("pin substitution "+mask);
  if(!eq(candidates(matrix,pins===0,"ignore-pin"),want))mutants["ignore-pin"]++;
  queries++;
 }
 for(const f of ["ignore-unknown","ignore-reverse"])if(!eq(candidates(matrix,true,f),got))mutants[f]++;
 matrices++;completions+=o.completions;certain+=got.length;if(got.length)nonempty++;
}
if(matrices!==19683||completions!==262144||queries!==314928||!certain||!nonempty||Object.values(mutants).some(v=>v===0))throw Error("coverage");
console.log(JSON.stringify({matrices,completions,queries,certain,nonempty,mutants,scope:"abstract trusted closed correspondence only"}));

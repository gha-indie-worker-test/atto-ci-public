// Bounded reference only: two allocation identities, complete inline binary fields,
// two projection levels, three abstract live points. No pointers, unions, packed
// overlapping storage, arbitrary indexing, or proof of compiler-issued identities.
// Root masks are may-alias sets, not user-provided disjointness certificates.
const paths=[[],...["0","1","*"].map(x=>[x]),...["0","1","*"].flatMap(x=>["0","1","*"].map(y=>[x,y]))];
const places=[1,2,3].flatMap(roots=>paths.map(path=>({roots,path})));
function mayOverlap(a,b){
  if(!(a.roots&b.roots))return false;
  for(let i=0;i<Math.min(a.path.length,b.path.length);i++){
    const x=a.path[i],y=b.path[i];
    if(x!=="*"&&y!=="*"&&x!==y)return false;
  }
  return true;
}
// Independent oracle: enumerate actual possible scalar leaves; no prefix algorithm.
function leaves(p){
  const out=[];
  for(let root=0;root<2;root++)for(let field=0;field<4;field++){
    const digits=[String(field>>1),String(field&1)];
    if((p.roots&(1<<root))&&p.path.every((x,i)=>x==="*"||x===digits[i]))out.push(root*4+field);
  }
  return out;
}
const footprint=places.map(leaves);
let cases=0,admitted=0,denied=0,placePairs=0;
const mutants={rootIdentity:0,prefixEquality:0,wildcardLiteral:0,denyReaders:0,ignoreTime:0,ignoreDisjointFields:0};
for(let i=0;i<places.length;i++)for(let j=0;j<places.length;j++){
  const a=places[i],b=places[j], overlap=mayOverlap(a,b);
  const common=footprint[i].some(x=>footprint[j].includes(x));
  if(overlap!==common||overlap!==mayOverlap(b,a))throw Error("place oracle");
  placePairs++;
  for(let x=0;x<8;x++)for(let y=0;y<8;y++)for(const w of [false,true])for(const z of [false,true]){
    const conflict=overlap&&!!(x&y)&&(w||z);
    const oracle=[0,1,2].some(t=>!!(x&(1<<t))&&!!(y&(1<<t))&&
      footprint[i].some(cell=>footprint[j].includes(cell)&&(w||z)));
    if(conflict!==oracle)throw Error("conflict oracle");
    cases++;if(conflict)denied++;else admitted++;
    if(conflict&&a.roots!==b.roots)mutants.rootIdentity++;
    if(conflict&&a.path.length!==b.path.length)mutants.prefixEquality++;
    if(conflict&&a.path.some((v,k)=>k<b.path.length&&v!==b.path[k]&&(v==="*"||b.path[k]==="*")))mutants.wildcardLiteral++;
    if(!conflict&&overlap&&(x&y)&&!w&&!z)mutants.denyReaders++;
    if(!conflict&&overlap&&!(x&y)&&(w||z))mutants.ignoreTime++;
    if(!conflict&&(a.roots&b.roots)&&!overlap&&(x&y)&&(w||z))mutants.ignoreDisjointFields++;
  }
}
if(cases!==389376||placePairs!==1521||admitted+denied!==cases||Object.values(mutants).some(n=>n===0))throw Error("coverage");
console.log(JSON.stringify({places:places.length,placePairs,cases,admitted,denied,mutants}));

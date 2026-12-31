// Synthetic graph proof model only. No compiler or guest code.
function oracle(g,s,partial){
 const d=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>i===j||!!(g&(1<<(3*i+j)))));
 for(let k=0;k<3;k++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)d[i][j]||=d[i][k]&&d[k][j];
 return d.map((_,j)=>{let m=partial?32:0;for(let i=0;i<3;i++)if(d[i][j])m|=((s>>i)&1)|(((s>>(i+3))&1)<<6);return m});
}
function update(g,s,p,ng,ns,np,old){
 let dirty=0;
 for(let k=0;k<9;k++)if((g^ng)&(1<<k))dirty|=1<<(k%3);
 for(let i=0;i<3;i++)if((s^ns)&((1<<i)|(1<<(i+3))))dirty|=1<<i;
 if(p!==np)dirty=7;
 for(let k=0;k<3;k++)for(let i=0;i<9;i++)if(((g|ng)&(1<<i))&&(dirty&(1<<Math.floor(i/3))))dirty|=1<<(i%3);
 const m=old.map((x,i)=>dirty&(1<<i)?(np?32:0)|((ns>>i)&1)|(((ns>>(i+3))&1)<<6):x);
 for(let k=0;k<3;k++)for(let i=0;i<9;i++)if((ng&(1<<i))&&(dirty&(1<<(i%3))))m[i%3]|=m[Math.floor(i/3)];
 return {m,dirty};
}
let cases=0,changed=0,staleMutants=0,edge=0,root=0,coverage=0;
for(let g=0;g<512;g++)for(let s=0;s<64;s++)for(let p=0;p<2;p++){
 const old=oracle(g,s,p);
 for(let edit=0;edit<16;edit++){
  let ng=g,ns=s,np=p;
  if(edit<9){ng^=1<<edit;edge++}else if(edit<15){ns^=1<<(edit-9);root++}else{np^=1;coverage++}
  const expected=oracle(ng,ns,np),actual=update(g,s,p,ng,ns,np,old);
  if(expected.some((m,i)=>m!==actual.m[i]))throw Error("incremental mismatch");
  if(expected.some((m,i)=>m!==old[i]))changed++;
  if(expected.some((m,i)=>(old[i]|m)!==m))staleMutants++;
  cases++;
 }
}
if(cases!==1048576||edge!==589824||root!==393216||coverage!==65536||
 changed!==388096||staleMutants!==194048)throw Error("inventory mismatch");
console.log(JSON.stringify({cases,edge,root,coverage,changed,staleMutants,mismatches:0}));

// Finite synthetic dependency-scope model, not a production compiler proof.
function check(){
 let edits=0, scopes=0, invalidated=0, staleLocal=0;
 const graph=(g)=>Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>!!(g&(1<<(3*i+j)))));
 const reach=g=>{const d=graph(g);for(let i=0;i<3;i++)d[i][i]=true;for(let k=0;k<3;k++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)d[i][j] ||= d[i][k]&&d[k][j];return d};
 const scope=(g,changed,root)=>{const seen=new Set([root]),q=[root];for(let i=0;i<q.length;i++){let a=q[i];for(let b=0;b<3;b++)if((g&(1<<(3*a+b)))&&!seen.has(b)){seen.add(b);q.push(b)}}return [...seen].sort((a,b)=>a-b).map(i=>[i,(changed>>i)&1,(g>>(3*i))&7])};
 for(let g=0;g<512;g++)for(let e=0;e<16;e++){
  const next=e<9?g^(1<<e):g,changed=e<9?0:e-8;
  const oldReach=reach(g),newReach=reach(next);
  let dirty=0;for(let i=0;i<3;i++)if((changed&(1<<i))||((g^next)&(7<<(3*i))))dirty|=1<<i;
  for(let i=0;i<3;i++){
   const expected=[0,1,2].some(j=>(dirty&(1<<j))&&(oldReach[i][j]||newReach[i][j]));
   const actual=JSON.stringify(scope(g,0,i))!==JSON.stringify(scope(next,changed,i));
   if(actual!==expected)throw Error("scope invalidation mismatch");
   if(actual){invalidated++;if(!(dirty&(1<<i)))staleLocal++}
   scopes++;
  }
  edits++;
 }
 return {edits,scopes,invalidated,staleLocal};
}
const result=check();
if(JSON.stringify(result)!=="{\"edits\":8192,\"scopes\":24576,\"invalidated\":19584,\"staleLocal\":8832}")throw Error("inventory mismatch");
console.log(JSON.stringify(result));

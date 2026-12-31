// Finite fixed-universe revision model. Partial observed call graphs cannot justify test exclusion.
function checkRevisionImpact() {
 const need=(v,m)=>{if(!v)throw Error(m)};
 const n=3, pairs=[];
 for(let a=0;a<n;a++)for(let b=0;b<n;b++)if(a!==b)pairs.push([a,b]);
 function edges(mask){return pairs.filter((_,i)=>mask&(1<<i))}
 function close(mask,seed) {
   const e=edges(mask);
   let changed=true;
   while(changed){const before=seed;for(const [a,b] of e)if(seed&(1<<b))seed|=1<<a;changed=before!==seed;}
   return seed;
 }
 function oracle(mask,seed) {
   let result=0;
   const e=edges(mask);
   for(let start=0;start<n;start++){
     const seen=new Set([start]),q=[start];
     for(let i=0;i<q.length;i++)for(const [a,b] of e)if(a===q[i]&&!seen.has(b)){seen.add(b);q.push(b);}
     if(q.some(i=>seed&(1<<i)))result|=1<<start;
   }
   return result;
 }
 let cases=0,omittedOwners=0,oldOnlyWithoutOwners=0,newOnlyWithoutOwners=0;
 for(let old=0;old<64;old++)for(let next=0;next<64;next++){
   let owners=0;
   pairs.forEach(([a],i)=>{if((old^next)&(1<<i))owners|=1<<a;});
   for(let changed=0;changed<8;changed++){
     const seed=changed|owners;
     const expected=oracle(old,seed)|oracle(next,seed);
     const got=close(old|next,seed);
     need(got===expected,"revision union closure disagrees");
     need(close(old&next,seed)===expected,"common-prefix closure disagrees");
     need((got&seed)===seed,"lost changed owner");
     if(close(old|next,changed)!==expected)omittedOwners++;
     if(close(old,changed)!==expected)oldOnlyWithoutOwners++;
     if(close(next,changed)!==expected)newOnlyWithoutOwners++;
     cases++;
   }
 }
 need(omittedOwners>0&&oldOnlyWithoutOwners>0&&newOnlyWithoutOwners>0,"negative controls not detected");
 return {graphs:64,revisionPairs:4096,cases,omittedOwners,oldOnlyWithoutOwners,newOnlyWithoutOwners};
}
console.log('REVISION_IMPACT '+JSON.stringify(checkRevisionImpact()));

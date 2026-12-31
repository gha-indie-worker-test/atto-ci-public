// Bounded exhaustive symbolic-label checks for the Cranelift-style scalar frame. No machine refinement claim.
function verifySlots(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 let shapes=0,slotPairs=0,frameReads=0,shadowChecks=0;
 const witnesses={alias:null,offByOne:null,reuse:null};
 for(let n=1;n<=7;n++)for(let k=1;k<=8;k++){
   shapes++;
   const slots=Array.from({length:k*n},(_,i)=>i),refs=[];
   for(let i=0;i<k;i++)for(let j=0;j<n;j++){
     const slot=i*n+j;assert(slot>=0&&slot<56&&slot<slots.length,"out of bounds");
     refs.push({i,j,slot});
   }
   for(const x of refs)for(const y of refs){
     assert((x.slot===y.slot)===(x.i===y.i&&x.j===y.j),"alias");slotPairs++;
     if(x.i!==y.i&&x.j===y.j&&!witnesses.reuse)witnesses.reuse={n,k,x,y,mutatedSlot:x.j};
     if(x.i===y.i&&x.j!==y.j&&!witnesses.alias)witnesses.alias={n,k,x,y,mutatedSlot:x.i*n};
   }
   for(let i=0;i<k;i++){
     const arg=`call:${i}`,caller=slots.map(s=>`capture:${s}`);
     const frame=[arg,...Array.from({length:n},(_,j)=>caller[i*n+j])];
     assert(frame.length<=8&&frame[0]===arg,"bad frame");
     for(let j=0;j<n;j++){
       assert(frame[j+1]===caller[i*n+j],"bad capture mapping");frameReads++;
       if(frame[j]!==frame[j+1]&&!witnesses.offByOne)witnesses.offByOne={n,k,i,j,expected:frame[j+1],actual:frame[j]};
     }
     for(let j=0;j<n;j++){
       const names=new Map(Array.from({length:n},(_,m)=>[`p${m}`,m+1]));
       names.set(`p${j}`,0);
       assert(frame[names.get(`p${j}`)]===arg,"shadowing");
       for(let m=0;m<n;m++)if(m!==j)assert(frame[names.get(`p${m}`)]===caller[i*n+m],"other capture changed");
       shadowChecks++;
     }
   }
 }
 assert(Object.values(witnesses).every(Boolean),"missing mutant witness");
 return {shapes,slotPairs,frameReads,shadowChecks,witnesses};
}
console.log(JSON.stringify(verifySlots()));

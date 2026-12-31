// Bounded reference for two paths, two observations and retained loans.
// Does not prove source/MIR range derivation, allocation identity or runtime.
function verifyLifetimeRangeCoverage(){
 const layouts=[{base:0,stride:1,width:1,offset:0},{base:3,stride:5,width:2,offset:2},{base:4294967296-16,stride:4,width:4,offset:0}];
 const range=xs=>[Math.min(...xs),Math.max(...xs)+1];
 const disjoint=(a,b)=>a[1]<=b[0]||b[1]<=a[0];
 const counts={histories:0,accepted:0,conservativeDenials:0,actualConflicts:0,unsafeAdmissions:0,mutants:{entryOnly:0,firstPathOnly:0,inclusiveBoundary:0,sameTimeOnly:0}};
 // Each path has two observations of each live loan. A certificate must
 // cover both time points on BOTH possible paths. Different paths need
 // not co-occur; the abstraction may conservatively reject them.
 for(const l of layouts)for(let code=0;code<4**8;code++){
   let word=code;const a=[],b=[];
   for(let i=0;i<4;i++){a.push(word%4);word=Math.floor(word/4);b.push(word%4);word=Math.floor(word/4);}
   const bytes=i=>{const start=l.base+i*l.stride+l.offset;return Array.from({length:l.width},(_,j)=>start+j);};
   // Independently enumerate actual same-path loan observations across
   // the lifetime. A retained loan can refer to an earlier cell, so
   // test all time pairs on the same path, not just synchronized pairs.
   let conflict=false,simultaneous=false;
   for(let path=0;path<2;path++)for(let x=0;x<2;x++)for(let y=0;y<2;y++){
     const overlap=bytes(a[2*path+x]).some(v=>bytes(b[2*path+y]).includes(v));
     if(overlap)conflict=true;
     if(x===y&&overlap)simultaneous=true;
   }
   const ar=range(a),br=range(b),admit=disjoint(ar,br);
   if(admit&&conflict){counts.unsafeAdmissions++;throw Error("unsound hull admission");}
   if(admit)counts.accepted++;else if(!conflict)counts.conservativeDenials++;
   if(conflict){
     counts.actualConflicts++;
     if(disjoint(range([a[0],a[2]]),range([b[0],b[2]])))counts.mutants.entryOnly++;
     if(disjoint(range(a.slice(0,2)),range(b.slice(0,2))))counts.mutants.firstPathOnly++;
     if(ar[1]-1<=br[0]||br[1]-1<=ar[0])counts.mutants.inclusiveBoundary++;
     if(!simultaneous)counts.mutants.sameTimeOnly++;
   }
   counts.histories++;
 }
 if(counts.histories!==196608||counts.accepted===0||counts.conservativeDenials===0||counts.unsafeAdmissions!==0||!Object.values(counts.mutants).every(n=>n>0))throw Error("vacuous verification");
 return counts;
}
console.log(JSON.stringify(verifyLifetimeRangeCoverage()));

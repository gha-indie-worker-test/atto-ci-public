// Full Atto only. Host reference over sorted signed-i64 sequences, not a compiled guest or actual borrowed slice implementation.
// Nearest tie: earlier tick, first stable observation. Range rejects lo>=hi.
function run(mutant="") {
 const min=-(1n<<63n),max=(1n<<63n)-1n,alphabet=[min,-2n,-1n,0n,1n,2n,max],queries=[min,min+1n,-3n,-2n,-1n,0n,1n,2n,3n,max-1n,max];
 const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 function fail(m){throw Error(m)}
 function bound(a,q,upper){
   let lo=0,hi=a.length,steps=0;
   while(lo<hi){
     const mid=lo+Math.floor((hi-lo)/2);
     if(a[mid]<q||(upper&&mutant!=="lower-as-upper"&&a[mid]===q))lo=mid+1;else hi=mid;
     if(++steps>Math.ceil(Math.log2(a.length+1)))fail("logarithmic bound");
   }
   return lo;
 }
 function positions(a,q) {
   const l=bound(a,q,false),u=bound(a,q,true);
   const floor=u===0?null:u-1,ceil=l===a.length?null:l;
   let nearest=null;
   if(floor!==null||ceil!==null){
     let tick;
     if(floor===null)tick=a[ceil];
     else if(ceil===null)tick=a[floor];
     else {
       const left=q-a[floor],right=a[ceil]-q;
       tick=(mutant==="late-tie"?left<right:left<=right)?a[floor]:a[ceil];
     }
     nearest=mutant==="last-duplicate"?bound(a,tick,true)-1:bound(a,tick,false);
   }
   return {l,u,floor,ceil,nearest};
 }
 function oracle(a,q){
   let l=a.length,u=a.length,floor=null,ceil=null,nearest=null,best=null;
   for(let i=0;i<a.length;i++){
     const v=a[i];
     if(v>=q&&l===a.length){l=i;ceil=i;}
     if(v>q&&u===a.length)u=i;
     if(v<=q)floor=i;
     const d=v>=q?v-q:q-v;
     if(best===null||d<best){best=d;nearest=i;}
   }
   return {l,u,floor,ceil,nearest};
 }
 let arrays=0,pointChecks=0,rangeChecks=0;
 function visit(a,start){
   arrays++;
   for(const q of queries){
     if(!same(positions(a,q),oracle(a,q)))fail("position oracle mismatch");
     pointChecks++;
   }
   for(const lo of queries)for(const hi of queries){
     const actual=lo>=hi?null:[bound(a,lo,false),bound(a,hi,mutant==="closed-range")];
     let expected=null;
     if(lo<hi)expected=[a.filter(x=>x<lo).length,a.filter(x=>x<hi).length];
     if(!same(actual,expected))fail("half-open range mismatch");
     rangeChecks++;
   }
   if(a.length===8)return;
   for(let i=start;i<alphabet.length;i++)visit([...a,alphabet[i]],i);
 }
 visit([],0);
 return {arrays,pointChecks,rangeChecks};
}

function main(){
 const result=run(), controls=["lower-as-upper","late-tie","last-duplicate","closed-range"];
 for(const mutant of controls){
   let caught=false;try{run(mutant)}catch(e){if(!/oracle mismatch|range mismatch/.test(e.message))throw e;caught=true}
   if(!caught)throw Error("undetected mutant "+mutant);
 }
 return {...result,mutationControls:controls.length,evidence:"BOUNDED_HOST_REFERENCE_ONLY"};
}
console.log(JSON.stringify(main()));

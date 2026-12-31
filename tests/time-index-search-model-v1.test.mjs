// MODEL_ONLY: bounded differential oracle; no compiler or production qualification.
import test from 'node:test';
function verifyTemporalIndex(){
  const MIN=-(1n<<63n),MAX=(1n<<63n)-1n;
  const ticks=[MIN,MIN+1n,-2n,0n,2n,MAX-1n,MAX];
  const probes=[MIN,MIN+1n,MIN+2n,-3n,-2n,-1n,0n,1n,2n,3n,MAX-2n,MAX-1n,MAX];
  function bound(a,q,upper,mutant){
    let lo=0,hi=a.length;
    while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);
      if(a[mid]<q||(a[mid]===q&&(upper||mutant==="lower-inclusive")))lo=mid+1;else hi=mid;
    }return lo;
  }
  function nearest(a,q,mutant){
    if(!a.length)return -1;
    const i=bound(a,q,false,mutant);
    if(i===0)return 0;
    if(i===a.length)return bound(a,a[i-1],false,mutant);
    const left=q-a[i-1],right=a[i]-q;
    if(left<right||(left===right&&mutant!=="nearest-later"))return bound(a,a[i-1],false,mutant);
    return i;
  }
  function overlap(a,b,c,d,mutant){return a<b&&c<d&&(mutant==="closed-overlap"?a<=d&&c<=b:a<d&&c<b);}
  const arrays=[];
  function enumerate(a,at){arrays.push(a);if(a.length===5)return;for(let i=at;i<ticks.length;i++)enumerate([...a,ticks[i]],i);}
  enumerate([],0);
  function run(mutant){
    let checks=0;
    const eq=(got,want,what)=>{checks++;if(got!==want)throw Error(what+": "+got+" != "+want);};
    for(const a of arrays){
      for(const q of probes){
        let l=a.findIndex(x=>x>=q),u=a.findIndex(x=>x>q);if(l<0)l=a.length;if(u<0)u=a.length;
        eq(bound(a,q,false,mutant),l,"lower");eq(bound(a,q,true,mutant),u,"upper");
        eq(bound(a,q,true,mutant)-1,u-1,"as-of");
        let best=-1;for(let j=0;j<a.length;j++){const delta=a[j]>=q?a[j]-q:q-a[j];if(best<0||delta<(a[best]>=q?a[best]-q:q-a[best]))best=j;}
        eq(nearest(a,q,mutant),best,"nearest");
        for(const b of probes){if(q>=b)continue;const got=bound(a,b,mutant==="closed-range",mutant)-bound(a,q,false,mutant);eq(got,a.filter(x=>q<=x&&x<b).length,"range");}
      }
    }
    for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)for(let c=-2;c<=2;c++)for(let d=-2;d<=2;d++){
      let witness=false;for(let x=-4;x<=4;x++)if(2*a<=x&&x<2*b&&2*c<=x&&x<2*d)witness=true;
      eq(overlap(a,b,c,d,mutant),witness,"overlap");
    }return checks;
  }
  const checks=run("none"),mutants={};
  for(const m of ["lower-inclusive","nearest-later","closed-range","closed-overlap"]){
    let failure;try{run(m);}catch(e){failure=e.message;}if(!failure)throw Error("surviving mutant: "+m);mutants[m]=failure;
  }
  return {scope:"MODEL_ONLY",arrays:arrays.length,checks,mutants};
}
test('temporal ordered lookup and interval mutation controls',()=>{console.log(JSON.stringify(verifyTemporalIndex()));});

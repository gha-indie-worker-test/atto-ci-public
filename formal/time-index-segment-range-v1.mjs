function verify(mutant=""){
  const max=1n<<62n;
  const valid=(w,l,r)=>w>0n&&w<=max&&(w&(w-1n))===0n&&l>=0n&&l<=r&&r<=w;
  function step(w,l,r){
    if(!valid(w,l,r))return null;
    if(l===r)return [0n,0n,0n,0n];
    return [(l&1n)?w+l:0n,(r&1n)?w+(r-1n):0n,w===1n?0n:l/2n+(mutant==="floor-left"?0n:l&1n),w===1n?0n:r/2n];
  }
  let ranges=0,nodes=0;
  for(let b=1n;b<=128n;b*=2n)for(let l=0n;l<=b;l++)for(let r=l;r<=b;r++){
    let left=[],right=[],w=b,lo=l,hi=r;
    while(w>0n&&lo<hi){
      const [a,z,nl,nh]=step(w,lo,hi);
      if(a)left.push([a,w]);if(z){if(mutant==="append-right")right.push([z,w]);else right.unshift([z,w]);}
      lo=nl;hi=nh;w/=2n;
    }
    let cursor=l;
    for(const [node,width] of [...left,...right]){
      const span=b/width,begin=(node-width)*span;
      if(begin!==cursor)throw Error("ordered cover");
      cursor+=span;nodes++;
    }
    if(cursor!==r)throw Error("exact cover");ranges++;
  }
  for(const [w,l,r] of [[max,max-1n,max],[max,0n,max],[max,0n,max-1n],[1n,0n,1n]]){
    const out=step(w,l,r);if(out.some(x=>x<0n||x>2n*max-1n))throw Error("signed coordinate");
  }
  return {ranges,nodes};
}
function main(){const result=verify();for(const m of ["floor-left","append-right"]){let caught=false;try{verify(m)}catch(e){if(!["ordered cover","exact cover"].includes(e.message))throw e;caught=true}if(!caught)throw Error("undetected "+m);}return {...result,mutants:2,evidence:"BOUNDED_HOST_REFERENCE_ONLY"}}
console.log(JSON.stringify(main()));

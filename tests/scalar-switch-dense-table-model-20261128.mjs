// HOST_ONLY: mathematical signed i64 model, not compiler or allocation evidence.
function verifyDenseSwitch(){
 const MIN=-(1n<<63n),MAX=(1n<<63n)-1n,CAP=64n;
 const starts=[MIN,MIN+1n,-64n,-1n,0n,1n,MAX-63n,MAX-1n,MAX];
 let tables=0,checks=0,overflowWitnesses=0,rejected=0;
 const make=(labels)=>{let lo=labels[0],hi=labels[labels.length-1],span=hi-lo+1n;if(span>CAP)return null;let t=Array(Number(span)).fill(-1);for(let i=0;i<labels.length;i++)t[Number(labels[i]-lo)]=i;return {lo,hi,t};};
 for(const base of starts)for(let w=1;w<=64;w++)for(const stride of [1n,2n,3n,7n]){
   const labels=[];for(let n=0n;n<BigInt(w)&&base+n<=MAX;n+=stride)labels.push(base+n);
   const plan=make(labels);if(!plan)throw Error("bounded span rejected");tables++;
   const values=new Set([MIN,MAX,plan.lo,plan.hi]);if(plan.lo>MIN)values.add(plan.lo-1n);if(plan.hi<MAX)values.add(plan.hi+1n);for(let x=plan.lo;x<=plan.hi;x++)values.add(x);
   for(const x of values){const want=labels.indexOf(x);const got=x<plan.lo||x>plan.hi?-1:plan.t[Number(x-plan.lo)];if(got!==want)throw Error("dispatch differs");checks++;}
 }
 for(const pair of [[MIN,MAX],[MIN,0n],[-1n,MAX],[0n,MAX]]){if(make(pair)!==null)throw Error("unbounded table accepted");rejected++;const wrapped=BigInt.asIntN(64,pair[1]-pair[0]+1n);if(wrapped<=CAP)overflowWitnesses++;}
 if(!overflowWitnesses)throw Error("overflow mutant survived");
 return {tables,checks,rejected,overflowWitnesses};
}
console.log(JSON.stringify(verifyDenseSwitch()));

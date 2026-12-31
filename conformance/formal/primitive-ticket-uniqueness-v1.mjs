import assert from 'node:assert/strict';
const max=(1n<<64n)-1n,last=max-1n;
const starts=[1n,2n,3n,(1n<<63n)-1n,1n<<63n,(1n<<63n)+1n,last-1n,last,max];
let states=0,success=0,exhausted=0;
for(const start of starts)for(const advance of [0n,1n,2n]){
 let current=start+advance;if(current>max)current=max;
 const a=current!==0n&&current!==max?current:0n;
 const next=current+1n;
 const b=a!==0n&&next!==max?next:0n;
 if(a!==0n)assert(a!==max);
 if(b!==0n){assert(b!==max&&b>a&&next>current);}
 if(a===0n)assert.equal(b,0n);
 if(current>=last)assert.equal(b,0n);
 states++;success+=Number(a!==0n)+Number(b!==0n);exhausted+=Number(a===0n||b===0n);
}
console.log(JSON.stringify({states,success,exhausted}));

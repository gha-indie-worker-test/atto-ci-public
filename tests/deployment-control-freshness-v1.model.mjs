function verify(){
const max=(1n<<64n)-1n, window=5000n;
const times=[0n,1n,2n,4999n,5000n,5001n,5002n,max-5001n,max-5000n,max-1n,max];
const mutations={future:0,expired:0,replay:0,before_receipt:0,wrong_boot:0,wrong_key:0,not_converged:0};
let cases=0,accepted=0;
for(const now of times)for(const sample of times)for(const reserved of times)for(const receipt of times)for(let mask=0;mask<8;mask++){
const boot=(mask&1)!==0,key=(mask&2)!==0,converged=(mask&4)!==0;
const oracle=sample>0n&&sample<=now&&sample+window>=now&&sample>reserved&&receipt>0n&&receipt<=sample&&boot&&key&&converged;
const checks={future:sample<=now,expired:now-sample<=window,replay:sample>reserved,before_receipt:receipt>0n&&receipt<=sample,wrong_boot:boot,wrong_key:key,not_converged:converged};
const reference=sample>0n&&Object.values(checks).every(Boolean);
if(reference!==oracle)throw Error("reference mismatch");
cases++;if(reference)accepted++;
for(const defect of Object.keys(mutations)){const mutant=sample>0n&&Object.entries(checks).every(([name,value])=>name===defect||value);if(mutant&&!oracle)mutations[defect]++;}
}
if(Object.values(mutations).some(n=>n===0))throw Error("negative control not detected");
return {cases,accepted,mutations};
}
console.log(JSON.stringify(verify()));

// Exhaustive bounded lexical capture witness; not compiler execution.
const report=(function model(){
 const names=["a","b","c","d"];
 let tested=0,admitted=0,denied=0;const caught={order:0,duplicate:0,shadow:0,uninitialized:0};
 for(let pm=1;pm<16;pm++)for(let cm=0;cm<16;cm++)for(let init=0;init<16;init++){
 const params=names.filter((_,i)=>pm&(1<<i));const eligible=names.filter((_,i)=>(cm&init)&(1<<i));
 for(let k=0;k<256;k++){
 const reads=Array.from({length:4},(_,j)=>names[(k>>(j*2))&3]);
 const reference=[];let valid=true;
 for(const n of reads){if(params.includes(n))continue;if(!eligible.includes(n)){valid=false;break;}if(!reference.includes(n))reference.push(n);}
 const classify=(mut="")=>{
 let free=reads.filter(n=>mut==="shadow"||!params.includes(n));
 if(free.some(n=>!(mut==="uninitialized"?names.filter((_,i)=>cm&(1<<i)):eligible).includes(n)))return null;
 if(mut!=="duplicate")free=[...new Set(free)];
 if(mut==="order")free.sort();
 return free;
 };
 const expected=valid?reference:null;
 if(JSON.stringify(classify())!==JSON.stringify(expected))throw Error("refinement mismatch");
 tested++;if(valid)admitted++;else denied++;
 for(const m of Object.keys(caught))if(JSON.stringify(classify(m))!==JSON.stringify(expected))caught[m]++;
 }}
 if(Object.values(caught).some(x=>!x))throw Error("undetected mutant");
 return {tested,admitted,denied,caught};
})();
console.log(JSON.stringify(report,null,2));

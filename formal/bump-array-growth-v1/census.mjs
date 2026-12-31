// Bounded abstract metadata census, not a runtime refinement.
function census(){
let cases=0,admitted=0,denied=0,grows=0,mutants={refund:0,loan:0,failed:0,capacity:0};
for(let c=1;c<=8;c++)for(let n=0;n<=c;n++)for(let used=8*c;used<=96;used+=8)for(let budget=used;budget<=96;budget+=8)for(const live of [false,true])for(const exclusive of [false,true])for(const alloc of [false,true]){
const grow=n===c,charge=grow?16*c:0,ok=live&&exclusive&&(!grow||(alloc&&used+charge<=budget));
const actual=ok?{n:n+1,c:grow?2*c:c,used:used+charge}:{n,c,used};
if(!(0<=actual.n&&actual.n<=actual.c&&actual.c*8<=actual.used&&actual.used<=budget))throw Error("invariant");
if(!ok&&JSON.stringify(actual)!==JSON.stringify({n,c,used}))throw Error("atomicity");
cases++; if(ok){admitted++;if(grow)grows++}else denied++;
if(grow&&live&&exclusive&&alloc&&used+8*c<=budget&&used+charge>budget)mutants.refund++;
if(live&&!exclusive&&!grow)mutants.loan++;
if(grow&&!alloc&&!ok)mutants.failed++;
if(grow&&ok&&n+1>c)mutants.capacity++;
}
if(Object.values(mutants).some(x=>!x)||!grows||!denied)throw Error("missing witness");
return {scope:"bump-growth-metadata-reference",cases,admitted,denied,grows,mutants}
}
console.log(JSON.stringify(census()));

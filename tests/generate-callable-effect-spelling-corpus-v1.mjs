// Deterministic differential corpus: one legal random ordering per mask,
// plus mixed valid/invalid rows. Output is input line, tab, expected result.
const lower=['throws','raises','panics','suspends','blocking','allocates','locks','spawns','sends','receives','nondeterministic','unsafe'];
const upper=['Throws','Raises','Panics','Suspends','Blocking','Allocates','Locks','Spawns','Sends','Receives','Nondeterministic','Unsafe'];
const variants=lower.map((n,i)=>['TRAILING:'+n,'ANNOTATION:'+upper[i]]);
variants[3].push('TRAILING:susp','PREFIX:susp','PREFIX:suspends','PREFIX:⧖','PREFIX:∂');
let state=0x6b1d5a23;function random(n){state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%n;}
function shuffle(xs){for(let i=xs.length-1;i>0;i--){let j=random(i+1);[xs[i],xs[j]]=[xs[j],xs[i]];}return xs;}
function row(mask){return shuffle(variants.flatMap((v,i)=>mask&(1<<i)?[v[random(v.length)]]:[]));}
function emit(xs,expected){console.log(xs.join('|')+'\t'+expected);}
for(let mask=0;mask<4096;mask++)emit(row(mask),mask);
const invalid=['ANNOTATION:suspends','TRAILING:Suspends','PREFIX:locks','ANNOTATION:Unknown','TRAILING:suspends ','TRAILING:','ANNOTATION:Throws(Error)','INVALID:Locks'];
for(let i=0;i<10000;i++){const mask=random(4096);const xs=row(mask);if(i%3===0){emit(xs,mask);}else if(i%3===1){const bit=random(12);if(!(mask&(1<<bit)))xs.push(variants[bit][random(variants[bit].length)]);xs.push(variants[bit][random(variants[bit].length)]);emit(shuffle(xs),'REJECT');}else{xs.push(invalid[random(invalid.length)]);emit(shuffle(xs),'REJECT');}}

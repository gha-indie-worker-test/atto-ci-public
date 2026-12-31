import fs from 'node:fs';
const {instance}=await WebAssembly.instantiate(fs.readFileSync(process.argv[2]), {});
const {range_flags}=instance.exports;
let n=0,m1=0,m2=0,m3=0;
for(const row of fs.readFileSync(0,'utf8').trim().split('\n')) {
  const [x,l,h,v]=row.split(' ').map(BigInt), e=Number(v), f=range_flags(x,l,h);
  if((f & ~31)!==0 || (f&1)!==e || ((f>>1)&1)!==e) throw Error(`case ${n}`);
  m1+=Number(((f>>2)&1)!==e); m2+=Number(((f>>3)&1)!==e); m3+=Number(((f>>4)&1)!==e); n++;
}
const result=`cases=${n} mutation_missing_guard=${m1} mutation_exclusive=${m2} mutation_unsigned=${m3}`;
console.log(result);
if(result!=='cases=14096 mutation_missing_guard=4717 mutation_exclusive=136 mutation_unsigned=3732') process.exit(1);

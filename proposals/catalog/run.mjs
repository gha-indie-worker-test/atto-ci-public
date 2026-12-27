import {readFileSync} from 'node:fs';
const data=readFileSync(process.argv[2]);
let i=0, count=0, accepted=0;
for(const y of [2013,2014,2015]) for(const rev of [2,3,4])
for(const a of [0,7,8,9,42]) for(const b of [0,7,8,9,42])
for(const [sa,sb] of [[0,99],[1,1],[99,0]]){
  const valid=id=>rev===3 && new Map([[7,2014],[8,2015],[9,2014]]).get(id)===y;
  const expected=valid(a)&&(!valid(b)||sa>=sb)?a:valid(b)?b:0;
  const size=data.readUInt32LE(i);
  if(data[i+4]!==expected || size>1048576 || i+5+size>data.length) throw Error("frame "+count);
  i+=5;
  const {main,panic_code}=new WebAssembly.Instance(new WebAssembly.Module(data.subarray(i,i+size))).exports;
  if(main()!==BigInt(expected)||Number(panic_code.value)!==0) throw Error("case "+count);
  i+=size; count++; accepted+=Number(expected!==0);
}
if(i!==data.length||count!==675||accepted!==75) throw Error("bad matrix");
console.log({count,accepted,abstained:count-accepted});

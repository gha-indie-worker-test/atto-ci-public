// Abstract layout checker, not source extraction or physical stack proof.
// Input: exact unsigned 64-bit byte quantities and half-open sequential
// lifetimes, including initialization, all uses and destruction. The frame
// base must be independently proved aligned to baseAlignment, and all live
// intervals and object sizes must be conservative. Each cell's alignment
// divides the base alignment (both powers of two). Range bound is established
// without wrapping by offset<=capacity and size<=capacity-offset. The checked
// half-open byte intervals then lie within the frame; for every pair with
// overlapping lifetimes they must not overlap in bytes. Pairwise reasoning
// proves no simultaneously live distinct cells alias the same frame byte.
// No claim about minimum mixed-size packing, CFG, recursion or suspension.
function verifyStackLayout(cells,capacity,baseAlignment,mut=0){
  // All byte quantities use exact unsigned 64-bit integers. Frame base is
  // assumed aligned to baseAlignment; actual ABI/physical stack is external.
  const max=(1n<<64n)-1n;
  const uint=x=>typeof x==="bigint"&&x>=0n&&x<=max;
  const pow2=x=>uint(x)&&x>0n&&(x&(x-1n))===0n;
  if(!Array.isArray(cells)||cells.length>256||!uint(capacity)||!pow2(baseAlignment))return false;
  for(const c of cells){
    if(!c||!uint(c.offset)||!uint(c.size)||c.size===0n||!pow2(c.align)||c.align>baseAlignment||
       !Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.end)||c.start<0||c.end<=c.start)return false;
    if(mut!==1&&c.offset%c.align!==0n)return false;
    if(mut===2){if(BigInt.asUintN(64,c.offset+c.size)>capacity)return false;}
    else if(c.offset>capacity||c.size>capacity-c.offset)return false;
  }
  for(let i=0;i<cells.length;i++)for(let j=0;j<i;j++){
    const a=cells[i],b=cells[j];
    const live=Math.max(a.start,b.start)<Math.min(a.end,b.end);
    const bytes=a.offset<b.offset+b.size&&b.offset<a.offset+a.size;
    if(bytes&&(mut===4||live)&&mut!==3)return false;
  }
  return true;
}
function exerciseStackLayout(verify){
 const shapes=[];
 for(let start=0;start<3;start++)for(let end=start+1;end<=3;end++)for(let size=1;size<=2;size++)for(const align of [1,2,4])
  shapes.push({start,end,size:BigInt(size),align:BigInt(align)});
 function oracle(cells,capacity){
  const used=new Set();
  for(const c of cells){
   if(c.offset% c.align!==0n)return false;
   for(let t=c.start;t<c.end;t++)for(let b=c.offset;b<c.offset+c.size;b++){
    if(b<0n||b>=capacity)return false;
    const key=t+":"+b;
    if(used.has(key))return false;
    used.add(key);
   }
  }
  return true;
 }
 let cases=0,accepted=0;const mutants=[0,0,0,0],witnesses=[null,null,null,null];
 for(const a of shapes)for(const b of shapes)for(let x=0;x<=4;x++)for(let y=0;y<=4;y++)for(let cap=0;cap<=4;cap++){
  const cells=[{...a,offset:BigInt(x)},{...b,offset:BigInt(y)}],capacity=BigInt(cap);
  const want=oracle(cells,capacity),got=verify(cells,capacity,4n);
  if(want!==got)throw Error("certificate mismatch");
  cases++;if(got)accepted++;
  for(let m=1;m<=4;m++)if(verify(cells,capacity,4n,m)!==want){mutants[m-1]++;witnesses[m-1]??={x,y,cap,a:a.start+":"+a.end,b:b.start+":"+b.end};}
 }
 const max=(1n<<64n)-1n;
 const wrapped=[{offset:max,size:2n,align:1n,start:0,end:1}];
 if(verify(wrapped,max,1n)||!verify(wrapped,max,1n,2))throw Error("unsigned overflow mutation not detected");
 mutants[1]++;witnesses[1]={offset:String(max),size:"2",capacity:String(max)};
 const invalid=[
  {offset:0n,size:0n,align:1n,start:0,end:1},
  {offset:0n,size:1n,align:3n,start:0,end:1},
  {offset:0n,size:1n,align:8n,start:0,end:1},
  {offset:-1n,size:1n,align:1n,start:0,end:1},
  {offset:0n,size:1n,align:1n,start:1,end:1},
  {offset:0n,size:1n,align:1n,start:0,end:Infinity}
 ];
 for(const c of invalid)if(verify([c],4n,4n))throw Error("invalid certificate accepted");
 if(!verify([{offset:max-1n,size:1n,align:1n,start:0,end:1}],max,1n))throw Error("valid high boundary");
 if(cases!==162000||mutants.some(n=>n===0)||accepted===0)throw Error("vacuous");
 return {cases,accepted,rejected:cases-accepted,invalid:invalid.length,mutants,witnesses};
}
console.log(JSON.stringify(exerciseStackLayout(verifyStackLayout)));

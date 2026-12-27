// Source-independent arithmetic model: exact product vs quotient check.
// Reduced widths exhaustive; 64-bit samples deterministic, not exhaustive.
const report=(function verifyMulQuotient(){
 const exact=(w,a,b)=>{const lo=-(1n<<BigInt(w-1)),hi=-lo-1n,p=a*b;return p<lo||p>hi?null:p};
 function candidate(w,a,b,mut=""){
  const lo=-(1n<<BigInt(w-1));
  if(a===-1n&&mut!=="omit-minus-one"){if(b===lo)return null;return -b}
  if(a===0n&&mut!=="omit-zero")return 0n;
  const r=BigInt.asIntN(w,a*b);
  if(a===0n||r===lo&&a===-1n)return "unexpected division trap";
  if(mut!=="omit-check"&&r/a!==b)return null;
  return r;
 }
 let small=0,full=0,overflow=0;
 const mutants=new Map([["omit-minus-one",null],["omit-zero",null],["omit-check",null]]);
 function check(w,a,b,fullWidth){
  const x=exact(w,a,b),y=candidate(w,a,b);
  if(x!==y)throw Error(`mismatch ${w} ${a} ${b}`);
  if(fullWidth){full++;if(x===null)overflow++}else small++;
  for(const [m,old] of mutants)if(old===null&&candidate(w,a,b,m)!==x)mutants.set(m,{width:w,a:String(a),b:String(b)});
 }
 for(let w=2;w<=9;w++){const lo=-(1n<<BigInt(w-1)),hi=-lo-1n;for(let a=lo;a<=hi;a++)for(let b=lo;b<=hi;b++)check(w,a,b,false)}
 const min=-(1n<<63n),max=-min-1n;
 const values=[min,min+1n,-4294967296n,-3037000500n,-3037000499n,-2n,-1n,0n,1n,2n,3037000499n,3037000500n,4294967296n,max-1n,max];
 for(const a of values)for(const b of values)check(64,a,b,true);
 let state=0x4d595df4d0f33173n;
 const next=()=>{state=BigInt.asUintN(64,state*6364136223846793005n+1442695040888963407n);return BigInt.asIntN(64,state)};
 for(let i=0;i<20000;i++){const a=next(),b=next();check(64,a,b,true);check(64,a,BigInt.asIntN(16,b),true);check(64,BigInt.asIntN(32,a),BigInt.asIntN(32,b),true);}
 if([...mutants.values()].some(v=>v===null))throw Error("missing mutation detection");
 return {smallWidthExhaustive:small,fullWidthSamples:full,fullWidthOverflow:overflow,fullWidthValues:full-overflow,mutants:[...mutants].map(([name,example])=>({name,...example}))};
})();
console.log(JSON.stringify(report,null,2));

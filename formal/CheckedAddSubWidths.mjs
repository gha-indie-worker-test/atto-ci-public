const widths=[8,16,32,64];
let out='; Candidate checked add/sub lowering equivalence. No compiler-refinement claim.\n(set-logic QF_BV)\n';
for(const n of widths){
 const w=n+1,s=n-1;
 const bv=(x,k)=>`(_ bv${x} ${k})`;
 const ext=(kind,x)=>`((_ ${kind}_extend 1) ${x})`;
 for(const [op,sym] of [['add','bvadd'],['sub','bvsub']]){
  const a=`a${n}${op}`,b=`b${n}${op}`,r=`r${n}${op}`,signed=`s${n}${op}`,unsigned=`u${n}${op}`,sa=`((_ extract ${s} ${s}) ${a})`,sb=`((_ extract ${s} ${s}) ${b})`,sr=`((_ extract ${s} ${s}) ${r})`;
  out+=`(declare-const ${a} (_ BitVec ${n}))\n(declare-const ${b} (_ BitVec ${n}))\n(define-fun ${r} () (_ BitVec ${n}) (${sym} ${a} ${b}))\n(define-fun ${signed} () (_ BitVec ${w}) (${sym} ${ext('sign',a)} ${ext('sign',b)}))\n(define-fun ${unsigned} () (_ BitVec ${w}) (${sym} ${ext('zero',a)} ${ext('zero',b)}))\n`;
  const signOverflow=`(and (${op==='add'?'=':'distinct'} ${sa} ${sb}) (distinct ${sa} ${sr}))`;
  const unsignedOverflow=op==='add'?`(bvult ${r} ${a})`:`(bvult ${a} ${b})`;
  out+=`(push)\n(assert (distinct ${signOverflow} (distinct ${signed} ${ext('sign',r)})))\n(check-sat)\n(pop)\n(push)\n(assert (distinct ${unsignedOverflow} (distinct ${unsigned} ${ext('zero',r)})))\n(check-sat)\n(pop)\n`;
  // Negative controls: unchecked wrap is not the exact widened result.
  const signedA=op==='add'?(1n<<BigInt(s))-1n:1n<<BigInt(s), unsignedA=op==='add'?(1n<<BigInt(n))-1n:0n;
  out+=`(push)\n(assert (= ${a} ${bv(signedA,n)}))\n(assert (= ${b} ${bv(1,n)}))\n(assert ${signOverflow})\n(check-sat)\n(pop)\n(push)\n(assert (= ${a} ${bv(unsignedA,n)}))\n(assert (= ${b} ${bv(1,n)}))\n(assert ${unsignedOverflow})\n(check-sat)\n(pop)\n`;
 }
}
process.stdout.write(out);

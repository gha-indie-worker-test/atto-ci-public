// Backend-neutral fixed-width arithmetic model; not compiler refinement.
let out = '; Checked narrowing and negation equivalence.\n(set-logic QF_BV)\n';
for (const n of [8, 16, 32, 64]) {
  const m=2*n, w=n+1, min=1n<<BigInt(n-1), max=min-1n, umax=(min<<1n)-1n;
  const x=`x${n}`, y=`y${n}`, t=`t${n}`, neg=`neg${n}`;
  const bv=(a,b)=>`(_ bv${a} ${b})`;
  const ext=(k,d,a)=>`((_ ${k}_extend ${d}) ${a})`;
  const query=(a)=>{out+=`(push)\n(assert ${a})\n(check-sat)\n(pop)\n`;};
  out+=`(declare-const ${x} (_ BitVec ${m}))\n(declare-const ${y} (_ BitVec ${n}))\n(define-fun ${t} () (_ BitVec ${n}) ((_ extract ${n-1} 0) ${x}))\n(define-fun ${neg} () (_ BitVec ${n}) (bvneg ${y}))\n`;
  const signFit=`(and (bvsge ${x} ${ext('sign',n,bv(min,n))}) (bvsle ${x} ${bv(max,m)}))`;
  const zeroFit=`(bvule ${x} ${bv(umax,m)})`;
  const signedNegOverflow=`(distinct (bvneg ${ext('sign',1,y)}) ${ext('sign',1,neg)})`;
  const unsignedNegOverflow=`(distinct (bvneg ${ext('zero',1,y)}) ${ext('zero',1,neg)})`;
  query(`(distinct ${signFit} (= ${x} ${ext('sign',n,t)}))`);
  query(`(distinct ${zeroFit} (= ${x} ${ext('zero',n,t)}))`);
  query(`(distinct ${signedNegOverflow} (= ${y} ${bv(min,n)}))`);
  query(`(distinct ${unsignedNegOverflow} (distinct ${y} ${bv(0,n)}))`);
  query(`(and (= ${x} ${bv(max+1n,m)}) (not ${signFit}))`);
  query(`(and (= ${x} ${bv(umax+1n,m)}) (not ${zeroFit}))`);
  query(`(and (= ${y} ${bv(min,n)}) ${signedNegOverflow})`);
  query(`(and (= ${y} ${bv(1,n)}) ${unsignedNegOverflow})`);
}
process.stdout.write(out);

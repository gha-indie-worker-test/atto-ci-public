// Deterministic guest-source candidates, not compiler execution evidence.
// Contract: atto-spec/language/numeric-semantics-v1.md.
// Decimal strings preserve exact signed i64 values across consumers.
export function buildCorpus(){
  const values=[-(2n**63n),-(2n**63n)+1n,-257n,-256n,-3n,-1n,0n,1n,3n,256n,257n,2n**63n-1n];
  const cases=[];
  for(const [i,n] of values.entries())for(const [j,d] of values.entries())for(const op of ["rem","mod"]){
    const expected=d===0n?{kind:"error",code:"division_by_zero"}:{kind:"value",value:String(op==="rem"?n%d:((n%d)+(d<0n?-d:d))%(d<0n?-d:d))};
    cases.push({id:`i64-${op}-${i}-${j}`,op,args:[String(n),String(d)],source:`fnc calc(int n, int d): int { return Integer.${op}(n, d); }\npub fnc main(): int { return calc(${n}, ${d}); }\n`,expected,status:"not_executed"});
  }
  return cases;
}

export function auditCorpus(cases){
  const ids=new Set(),sources=new Set();let values=0,errors=0,omit=0,wrongSign=0,overflow=0;
  for(const c of cases){
    if(ids.has(c.id)||sources.has(c.source))throw Error("duplicate case");
    ids.add(c.id);sources.add(c.source);
    if(c.status!=="not_executed")throw Error("fabricated execution status");
    const [n,d]=c.args.map(BigInt);
    if(d===0n){if(c.expected.kind!=="error"||c.expected.code!=="division_by_zero")throw Error("zero divisor");errors++;continue}
    const r=n-(n/d)*d;
    const mag=d<0n?-d:d;
    const expected=c.op==="rem"?r:r<0n?r+mag:r;
    if(c.expected.kind!=="value"||BigInt(c.expected.value)!==expected)throw Error("oracle disagreement");
    if(expected<-(2n**63n)||expected>2n**63n-1n)throw Error("range");
    if(c.op==="mod"&&(expected<0n||expected>=mag))throw Error("Euclidean range");
    if(c.op==="rem"&&(r<=-mag||r>=mag||(r!==0n&&(r<0n)!==(n<0n))))throw Error("remainder range/sign");
    if(c.op==="mod"&&expected!==r)omit++;
    if(c.op==="mod"&&r<0n&&d<0n&&expected!==r+d)wrongSign++;
    if(n===-(2n**63n)&&d===-1n&&expected===0n)overflow++;
    values++;
  }
  if(cases.length!==288||values!==264||errors!==24||omit===0||wrongSign===0||overflow!==2)throw Error("coverage");
  return {cases:cases.length,values,errors,omit,wrongSign,overflow};
}

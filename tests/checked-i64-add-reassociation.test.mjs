import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateCheckedI64Outcome} from '../src/checked-i64-oracle.mjs';
const lo=-(1n<<63n),hi=(1n<<63n)-1n;
const fits=x=>lo<=x&&x<=hi;
const lit=x=>({op:'literal',value:String(x)});
const add=(a,b)=>({op:'add',args:[a,b]});
const fault={status:'error',code:'integer_overflow'};
const expect=(p,t)=>fits(p)&&fits(t)?{status:'ok',decimal:String(t)}:fault;
const edges=[lo,lo+1n,-(1n<<62n),-2n,-1n,0n,1n,2n,1n<<62n,hi-1n,hi];
function outcomes(a,b,c){return [evaluateCheckedI64Outcome(add(add(lit(a),lit(b)),lit(c))),evaluateCheckedI64Outcome(add(lit(a),add(lit(b),lit(c))))];}

test('checked addition regrouping is legal exactly under the pure arithmetic admission condition',()=>{
  let triples=0,equal=0,unsafe=0,nonnegative=0,nonpositive=0,bothPartial=0,totalOverflow=0;
  function check(a,b,c){
    const ab=a+b,bc=b+c,t=a+b+c;
    const [l,r]=outcomes(a,b,c);
    assert.deepEqual(l,expect(ab,t));assert.deepEqual(r,expect(bc,t));
    const same=l.status===r.status&&(l.status==='error'||l.decimal===r.decimal);
    assert.equal(same,!fits(t)||fits(ab)===fits(bc));
    if(a>=0n&&b>=0n&&c>=0n){nonnegative++;assert.ok(same);}
    if(a<=0n&&b<=0n&&c<=0n){nonpositive++;assert.ok(same);}
    if(fits(ab)&&fits(bc)){bothPartial++;assert.ok(same);}
    if(!fits(t)){totalOverflow++;assert.ok(same);}
    triples++;if(same)equal++;else unsafe++;
  }
  for(const a of edges)for(const b of edges)for(const c of edges)check(a,b,c);
  let s=0x8f3d9b01d72a4c65n;
  function next(){s=BigInt.asUintN(64,s^(s<<13n));s=BigInt.asUintN(64,s^(s>>7n));s=BigInt.asUintN(64,s^(s<<17n));return BigInt.asIntN(64,s);}
  for(let i=0;i<4096;i++)check(next(),next(),next());
  assert.equal(triples,5427);assert.ok(unsafe>0&&equal>0);
  console.log(JSON.stringify({triples,equal,unsafe,nonnegative,nonpositive,bothPartial,totalOverflow,oracleComparisons:triples*2}));
});
test('unconditional reassociation both removes and introduces an observable overflow',()=>{
  assert.deepEqual(outcomes(hi,1n,-1n),[fault,{status:'ok',decimal:String(hi)}]);
  assert.deepEqual(outcomes(-1n,1n,hi),[{status:'ok',decimal:String(hi)},fault]);
});

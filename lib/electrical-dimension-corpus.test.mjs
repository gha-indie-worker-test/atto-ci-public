import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const rows=readFileSync(new URL('../fixtures/electrical-dimensions-v1.tsv',import.meta.url),'utf8').trim().split('\n').filter(line=>!line.startsWith('#')).map(line=>line.split('\t'));
const zero=[0,0,0,0], axes=['Length','Time','Mass','ElectricCurrent'];
const same=(a,b)=>a.every((n,i)=>n===b[i]);
const sum=(a,b,sign=1)=>a.map((n,i)=>n+sign*b[i]);
const gcd=(a,b)=>b===0n?a:gcd(b,a%b);
const fraction=(n,d)=>{const g=gcd(n,d);return [n/g,d/g];};
const mul=(a,b)=>fraction(a[0]*b[0],a[1]*b[1]);
const div=(a,b)=>fraction(a[0]*b[1],a[1]*b[0]);
const equalScale=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const one=[1n,1n], min=-(1n<<63n),max=(1n<<63n)-1n;
class Rejection extends Error {}
const reject=code=>{throw new Rejection(code);};
const checked=(n,code='integerOverflow')=>n<min||n>max?reject(code):n;

// Independent dense-vector and unbounded-rational oracle for this fixture profile.
// It is intentionally not a compiler and does not grant backend qualification.
function declarations(prefix) {
  const dims=new Map(), units=new Map(), canonical=new Set();
  for(const statement of prefix.split(';').map(x=>x.trim()).filter(Boolean)){
    const d=statement.match(/^define dimension (\w+)(?:\s*=\s*(.+))?$/);
    if(d){
      let vector;
      if(!d[2]){const i=axes.indexOf(d[1]);assert.ok(i>=0);vector=zero.map((_,j)=>i===j?1:0);}
      else{
        const factors=d[2].split(/\s*([*/])\s*/);
        assert.ok(dims.has(factors[0]));
        vector=[...dims.get(factors[0])];
        for(let i=1;i<factors.length;i+=2){
          assert.ok(dims.has(factors[i+1]));
          vector=sum(vector,dims.get(factors[i+1]),factors[i]==='/'?-1:1);
        }
      }
      if(same(vector,zero)||[...dims.values()].some(x=>same(x,vector)))reject('E_UNIT_DIMENSION');
      assert.ok(!dims.has(d[1]));dims.set(d[1],vector);continue;
    }
    const u=statement.match(/^define unit (\w+): (\w+)(?: = (\w+) ([*/]) (\d+))?$/);
    assert.ok(u,statement);assert.ok(dims.has(u[2]));assert.ok(!units.has(u[1]));
    const dim=dims.get(u[2]);
    let scale=one;
    if(u[3]){
      const prior=units.get(u[3]);assert.ok(prior);assert.ok(same(prior.dim,dim));
      const factor=BigInt(u[5]);assert.ok(factor>0n);
      scale=mul(prior.scale,u[4]==='/'?[1n,factor]:[factor,1n]);
    } else {assert.ok(!canonical.has(u[2]));canonical.add(u[2]);}
    units.set(u[1],{dim,scale});
  }
  return units;
}
function evaluate(source){
  const [prefix,body]=source.split(' type Positive = int where self > 0; pub fnc main() -> int { return ');
  assert.ok(body?.endsWith('; }'));
  const units=declarations(prefix);
  // These absolute SI vectors are independent of the declaration equations.
  const expected={Ampere:[0,0,0,1],Volt:[2,-3,1,-1],Ohm:[2,-3,1,-2],Watt:[2,-3,1,0],Joule:[2,-2,1,0],Coulomb:[0,1,0,1],Farad:[-2,4,-1,2],Siemens:[-2,3,-1,2],Weber:[2,-2,1,-1],Tesla:[0,-2,1,-1],Henry:[2,-2,1,-2]};
  for(const [name,vector] of Object.entries(expected))assert.deepEqual(units.get(name).dim,vector,name);
  const expr=body.slice(0,-3), tokens=expr.match(/to_unit|[A-Za-z_][A-Za-z_0-9]*|\d+|[<>().+*/-]/g)||[];
  assert.equal(tokens.join(''),expr.replace(/\s/g,''));
  let i=0;
  const peek=()=>tokens[i];
  const take=w=>{const x=tokens[i++];if(w!==undefined)assert.equal(x,w);return x;};
  function atom(){
    let a;
    if(peek()==='-'){take('-');const v=atom();return {...v,n:checked(-v.n)};}
    if(peek()==='('){take('(');a=expression(0);take(')');}
    else {
      const n=checked(BigInt(take()));
      let u={dim:zero,scale:one};
      if(peek()==='<'){take('<');u=units.get(take());assert.ok(u);take('>');}
      a={n,...u};
    }
    while(peek()==='.'){
      take('.');take('to_unit');take('<');const u=units.get(take());assert.ok(u);take('>');take('(');take(')');
      if(!same(a.dim,u.dim))reject('E_UNIT_DIMENSION');
      const [n,d]=div(a.scale,u.scale);const p=a.n*n;
      if(p%d!==0n)reject('E_UNIT_INEXACT');
      a={n:checked(p/d,'E_UNIT_RANGE'),...u};
    }
    return a;
  }
  function expression(minimum){
    let a=atom();
    while(['+','-','*','/'].includes(peek())){
      const op=peek(),p=op==='+'||op==='-'?1:2;if(p<minimum)break;
      take();const b=expression(p+1);
      if(op==='+'||op==='-'){
        if(!same(a.dim,b.dim))reject('E_UNIT_DIMENSION');
        if(!equalScale(a.scale,b.scale))reject('E_UNIT_SCALE');
        a={...a,n:checked(op==='+'?a.n+b.n:a.n-b.n)};
      } else if(op==='*')a={n:checked(a.n*b.n),dim:sum(a.dim,b.dim),scale:mul(a.scale,b.scale)};
      else{
        if(b.n===0n)reject('divisionByZero');
        a={n:checked(a.n/b.n),dim:sum(a.dim,b.dim,-1),scale:div(a.scale,b.scale)};
      }
    }
    return a;
  }
  const r=expression(0);assert.equal(i,tokens.length);
  if(!same(r.dim,zero)||!equalScale(r.scale,one))reject('E_UNIT_ERASURE');
  return ['value',String(r.n)];
}

test('all electrical dimension fixtures agree with independent exact oracle',()=>{
  assert.equal(rows.length,27);
  assert.equal(new Set(rows.map(x=>x[0])).size,27);
  const count={value:0,diagnostic:0,arithmeticFailure:0};
  for(const row of rows){
    assert.equal(row.length,4);
    const [id,kind,expected,source]=row;
    let actual;
    try{actual=evaluate(source);}catch(e){
      if(!(e instanceof Rejection))throw e;
      actual=[e.message.startsWith('E_UNIT_')?'diagnostic':'arithmeticFailure',e.message];
    }
    assert.deepEqual(actual,[kind,expected],id);
    count[kind]++;
  }
  assert.deepEqual(count,{value:17,diagnostic:8,arithmeticFailure:2});
});

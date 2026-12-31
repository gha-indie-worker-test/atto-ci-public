// Independent reference model for the expression subset of the shared corpus.
// It checks the expected outcomes, not any backend's parser, type checker or codegen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compoundDimensionCases } from './compound-dimension-corpus.mjs';

const dim=(a,b,c)=>[a,b,c]; // Length, Time, Mass
const zero=dim(0,0,0);
const vec=(a,b,k)=>a.map((x,i)=>x+k*b[i]);
const equal=(a,b)=>a.every((x,i)=>x===b[i]);
const gcd=(a,b)=>b===0n?(a<0n?-a:a):gcd(b,a%b);
const scale=(n,d)=>{const g=gcd(n,d);return [n/g,d/g];};
const mul=(a,b)=>scale(a[0]*b[0],a[1]*b[1]);
const div=(a,b)=>scale(a[0]*b[1],a[1]*b[0]);
const sameScale=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const unit=(d,n=1n,s=1n)=>({d,s:scale(n,s)});
// Independent, literal dimensional oracle. No declaration parsing is claimed.
const units=Object.freeze({
  Meter:unit(dim(1,0,0)), Centimeter:unit(dim(1,0,0),1n,100n),
  Second:unit(dim(0,1,0)), Kilogram:unit(dim(0,0,1)),
  MeterPerSecond:unit(dim(1,-1,0)), MeterPerSecondSquared:unit(dim(1,-2,0)),
  Newton:unit(dim(1,-2,1)), Kilonewton:unit(dim(1,-2,1),1000n),
  Joule:unit(dim(2,-2,1)), Watt:unit(dim(2,-3,1)),
  SquareMeter:unit(dim(2,0,0)), Pascal:unit(dim(-1,-2,1))
});
const scalar=unit(zero);
const lo=-(1n<<63n), hi=(1n<<63n)-1n;
class ReferenceFailure extends Error {
  constructor(category) {super(category);this.category=category;}
}
const fail=category=>{throw new ReferenceFailure(category);};
const checked=(n,category='integerOverflow')=>n<lo||n>hi?fail(category):n;
const value=(n,u=scalar)=>({n,d:u.d,s:u.s});

function evaluateBody(body) {
  const tokens=body.match(/to_unit|[A-Za-z_][A-Za-z_0-9]*|\d+|[<>().=;+*/-]/g)||[];
  assert.equal(tokens.join(''),body.replace(/\s/g,''),'unrecognized source token');
  let i=0;
  const vars=Object.create(null);
  const peek=()=>tokens[i];
  const take=expected=>{
    if(expected!==undefined)assert.equal(peek(),expected,'reference grammar');
    return tokens[i++];
  };
  function atom() {
    if(peek()==='-'){take('-');const a=atom();return value(checked(-a.n),a);}
    let a;
    if(peek()==='('){take('(');a=expr(0);take(')');}
    else if(/^\d+$/.test(peek()||'')){
      const n=BigInt(take());let u=scalar;
      if(peek()==='<'){take('<');const name=take();assert.ok(Object.hasOwn(units,name));u=units[name];take('>');}
      a=value(checked(n),u);
    }else{
      const name=take();assert.ok(Object.hasOwn(vars,name),'unknown reference binding');a=vars[name];
    }
    while(peek()==='.'){
      take('.');take('to_unit');take('<');const name=take();assert.ok(Object.hasOwn(units,name));
      const u=units[name];take('>');take('(');take(')');
      if(!equal(a.d,u.d))fail('E_UNIT_DIMENSION');
      const s=div(a.s,u.s), numerator=a.n*s[0];
      if(numerator%s[1]!==0n)fail('E_UNIT_INEXACT');
      a=value(checked(numerator/s[1],'E_UNIT_RANGE'),u);
    }
    return a;
  }
  function expr(min) {
    let a=atom();
    while(['+','-','*','/'].includes(peek())){
      const op=peek(), p=op==='+'||op==='-'?1:2;
      if(p<min)break;
      take();const b=expr(p+1);
      if(op==='+'||op==='-'){
        if(!equal(a.d,b.d))fail('E_UNIT_DIMENSION');
        if(!sameScale(a.s,b.s))fail('E_UNIT_SCALE');
        a=value(checked(op==='+'?a.n+b.n:a.n-b.n),a);
      }else if(op==='*')a={n:checked(a.n*b.n),d:vec(a.d,b.d,1),s:mul(a.s,b.s)};
      else {
        if(b.n===0n)fail('divisionByZero');
        a={n:checked(a.n/b.n),d:vec(a.d,b.d,-1),s:div(a.s,b.s)};
      }
    }
    return a;
  }
  while(peek()==='val'){
    take('val');const name=take();take('=');vars[name]=expr(0);take(';');
  }
  take('return');const a=expr(0);take(';');assert.equal(i,tokens.length);
  if(!equal(a.d,zero)||!sameScale(a.s,[1n,1n]))fail('E_UNIT_ERASURE');
  return {kind:'value',decimal:String(a.n)};
}

test('compound expression oracle independently agrees with 27 exact corpus outcomes',()=>{
  // These nine fixtures need a separate declaration/name-resolution proof.
  const declarationOnly=new Set(['forward','cycle','dimensionless','same-vector','base-vector',
    'duplicate','wrong-scale','exponent','factor-limit']);
  const skipped=new Set(), counts={value:0,diagnostic:0,arithmeticFailure:0};
  assert.equal(compoundDimensionCases.length,36);
  for(const row of compoundDimensionCases){
    const id=row.source.match(/^generated-binding-compound-(.+)\.atto$/)?.[1];
    assert.ok(id,row.source);
    const body=row.text.match(/pub fnc main\(\) -> int \{ (.*) \}\n$/)?.[1];
    assert.ok(body,row.source);
    if(declarationOnly.has(id)){
      assert.equal(body,'return 42;');
      assert.equal(row.expected.kind,'diagnostic');
      skipped.add(id);continue;
    }
    let actual;
    try{actual=evaluateBody(body);}
    catch(error){
      if(!(error instanceof ReferenceFailure))throw error;
      actual={kind:error.category.startsWith('E_UNIT_')?'diagnostic':'arithmeticFailure',category:error.category};
    }
    assert.deepEqual(actual,row.expected,row.source);
    counts[actual.kind]++;
  }
  assert.deepEqual(skipped,declarationOnly);
  assert.deepEqual(counts,{value:18,diagnostic:7,arithmeticFailure:2});
});

// Declaration-only semantics for the ordinary bounded pilot, not the strict profile.
class DeclarationFailure extends Error {}
const rejectDeclaration=category=>{throw new DeclarationFailure(category);};
const dimensionKey=vector=>JSON.stringify([...vector].filter(([,n])=>n!==0).sort(([a],[b])=>a<b?-1:a>b?1:0));
function validateDeclarations(source) {
  const prelude=source.split(' type Positive =')[0];
  assert.ok(prelude!==source,'missing fixture prelude delimiter');
  const dimensions=new Map(), namedVectors=new Set(), registeredUnits=new Map(), canonical=new Set();
  for(const raw of prelude.split(';')){
    const statement=raw.trim();
    if(!statement)continue;
    const match=statement.match(/^define (dimension|unit) ([A-Za-z][A-Za-z0-9]*)(.*)$/);
    assert.ok(match,'unmodeled declaration: '+statement);
    const [,kind,name,tail]=match;
    if(dimensions.has(name)||registeredUnits.has(name))rejectDeclaration('E_UNIT_DUPLICATE');
    if(kind==='dimension'){
      let vector=new Map([[name,1]]);
      if(tail.trim()){
        const expr=tail.match(/^\s*=\s*(.+)$/)?.[1];
        assert.ok(expr,'missing dimension expression');
        const tokens=expr.match(/[A-Za-z][A-Za-z0-9]*|[*/]/g)||[];
        assert.equal(tokens.join(''),expr.replace(/\s/g,''));
        assert.equal(tokens.length%2,1);
        vector=new Map();
        for(let i=0;i<tokens.length;i+=2){
          if(i/2>=128)rejectDeclaration('E_UNIT_LIMIT');
          const factor=dimensions.get(tokens[i]);
          if(!factor)rejectDeclaration('E_UNIT_NAME');
          const sign=i&&tokens[i-1]==='/'?-1:1;
          if(i)assert.ok(['*','/'].includes(tokens[i-1]));
          for(const [base,exponent] of factor){
            const next=(vector.get(base)||0)+sign*exponent;
            if(Math.abs(next)>64)rejectDeclaration('E_UNIT_LIMIT');
            if(next===0)vector.delete(base);else vector.set(base,next);
          }
          if(vector.size>32)rejectDeclaration('E_UNIT_LIMIT');
        }
      }
      const key=dimensionKey(vector);
      if(!vector.size||namedVectors.has(key))rejectDeclaration('E_UNIT_DIMENSION');
      namedVectors.add(key);dimensions.set(name,vector);
    }else{
      const m=tail.match(/^\s*:\s*([A-Za-z][A-Za-z0-9]*)(?:\s*=\s*([A-Za-z][A-Za-z0-9]*)(?:\s*([*/])\s*([0-9]+))?)?\s*$/);
      assert.ok(m,'unmodeled unit declaration');
      const [,dimension,base,operator,coefficient]=m;
      if(!dimensions.has(dimension))rejectDeclaration('E_UNIT_NAME');
      const key=dimensionKey(dimensions.get(dimension));
      if(base){
        const prior=registeredUnits.get(base);
        if(!prior)rejectDeclaration('E_UNIT_NAME');
        if(prior.key!==key)rejectDeclaration('E_UNIT_DIMENSION');
        const f=coefficient===undefined?1n:BigInt(coefficient);
        assert.ok(f>0n,'fixture assumes a positive scaling factor');
        registeredUnits.set(name,{key,n:prior.n*(operator==='*'?f:1n),d:prior.d*(operator==='/'?f:1n)});
      }else{
        if(canonical.has(key))rejectDeclaration('E_UNIT_DUPLICATE');
        canonical.add(key);registeredUnits.set(name,{key,n:1n,d:1n});
      }
    }
  }
  return {dimensions,registeredUnits};
}

test('all 36 declaration prefixes agree with the bounded dimension policy',()=>{
  const invalid=new Set(['forward','cycle','dimensionless','same-vector','base-vector',
    'duplicate','wrong-scale','exponent','factor-limit']);
  let admitted=0,denied=0;
  for(const row of compoundDimensionCases){
    const id=row.source.match(/^generated-binding-compound-(.+)\.atto$/)?.[1];
    assert.ok(id,row.source);
    let actual;
    try{actual=validateDeclarations(row.text);}
    catch(error){
      if(!(error instanceof DeclarationFailure))throw error;
      assert.ok(invalid.has(id),row.source);
      assert.deepEqual({kind:'diagnostic',category:error.message},row.expected,row.source);
      denied++;continue;
    }
    assert.ok(!invalid.has(id),'invalid prefix admitted: '+row.source);
    // Compare the two independent models on all declared units, including exact scales.
    for(const [name,expected] of Object.entries(units)){
      const actualUnit=actual.registeredUnits.get(name);
      assert.ok(actualUnit,name);
      const vector=new Map(['Length','Time','Mass'].map((key,i)=>[key,expected.d[i]]));
      assert.equal(actualUnit.key,dimensionKey(vector),name);
      assert.equal(actualUnit.n*expected.s[1],actualUnit.d*expected.s[0],name);
    }
    admitted++;
  }
  assert.deepEqual({admitted,denied},{admitted:27,denied:9});
});

test('bounded declaration edge witnesses distinguish exponent and factor limits',()=>{
  const prefix='define dimension Length; define dimension Time;';
  const check=expression=>validateDeclarations(prefix+' define dimension Edge = '+expression+'; type Positive = int where self > 0;');
  assert.equal(check(Array(64).fill('Length').join('*')).dimensions.get('Edge').get('Length'),64);
  assert.throws(()=>check(Array(65).fill('Length').join('*')), /E_UNIT_LIMIT/);
  // 128 factors, with cancellation keeping exponents small and final vector distinct.
  const at128='Length*Length'+('*Time/Time').repeat(63);
  assert.equal(check(at128).dimensions.get('Edge').get('Length'),2);
  assert.throws(()=>check(at128+'*Time'),/E_UNIT_LIMIT/);
  assert.throws(()=>check('Length/Length'),/E_UNIT_DIMENSION/);
  assert.throws(()=>check('Length*Edge'),/E_UNIT_NAME/);
});

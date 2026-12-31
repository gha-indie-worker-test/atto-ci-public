// Independent typed scalar reference emitter; not an Atto compiler or parity receipt.
import assert from 'node:assert/strict';
const MIN = -(1n << 63n), MAX = (1n << 63n) - 1n;
const checked = n => { if (n < MIN || n > MAX) throw RangeError('overflow'); return n; };
const C = n => ({op:'const', n:BigInt(n)}), X = {op:'read'}, F = {op:'flag'};
const S = (delta, post) => ({op:'step', delta:BigInt(delta), post});
const A = (a,b) => ({op:'add',a,b}), W = a => ({op:'write',a});
const I = (c,a,b) => ({op:'if',c,a,b});
const E = (a,b) => ({op:'eq',a,b});
function type(e) {
  switch(e.op) {
    case 'const': checked(e.n); return 'i64';
    case 'read': return 'i64';
    case 'flag': return 'bool';
    case 'step': assert.ok(e.delta === 1n || e.delta === -1n); assert.equal(typeof e.post,'boolean'); return 'i64';
    case 'write': assert.equal(type(e.a),'i64'); return 'i64';
    case 'add': case 'eq': assert.equal(type(e.a),'i64'); assert.equal(type(e.b),'i64'); return e.op === 'eq' ? 'bool' : 'i64';
    case 'if': assert.equal(type(e.c),'bool'); assert.equal(type(e.a),type(e.b)); return type(e.a);
    default: throw Error('unknown typed node');
  }
}
// Separate source-level evaluation: arbitrary-precision arithmetic and mutable cell.
function evaluate(e, cell, flag) {
  switch(e.op) {
    case 'const': return e.n;
    case 'read': return cell.x;
    case 'flag': return flag;
    case 'step': { const old=cell.x; const next=checked(old+e.delta); cell.x=next; return e.post?old:next; }
    case 'write': { const value=evaluate(e.a,cell,flag); cell.x=value; return value; }
    case 'add': { const a=evaluate(e.a,cell,flag), b=evaluate(e.b,cell,flag); return checked(a+b); }
    case 'eq': return evaluate(e.a,cell,flag)===evaluate(e.b,cell,flag);
    case 'if': return evaluate(e.c,cell,flag)?evaluate(e.a,cell,flag):evaluate(e.b,cell,flag);
    default: throw Error('unknown node');
  }
}
const u = n => { const b=[]; do { let v=n&127; n>>>=7; if(n) v|=128; b.push(v); }while(n); return b; };
const s = n => { const b=[]; while(true){let v=Number(n&127n); n>>=7n; const end=(n===0n && !(v&64))||(n===-1n && !!(v&64)); b.push(end?v:v|128); if(end)return b;} };
const sec = (id,b) => [id,...u(b.length),...b];
const name = x => [...u(x.length),...Buffer.from(x)];
function emit(root) {
  assert.equal(type(root),'i64');
  let locals=0;
  const fresh=()=>2+locals++, get=i=>[0x20,...u(i)], set=i=>[0x21,...u(i)], tee=i=>[0x22,...u(i)];
  const read=[0x23,0], store=[0x24,0], lit=n=>[0x42,...s(n)];
  const guard=cond=>[...cond,0x04,0x40,0x00,0x0b]; // trap before store
  function lower(e) {
    switch(e.op) {
      case 'const': return lit(e.n);
      case 'read': return read;
      case 'flag': return get(1);
      case 'step': { const old=fresh(), next=fresh(); return [...read,...set(old),...guard([...get(old),...lit(e.delta===1n?MAX:MIN),0x51]),...get(old),...lit(e.delta),0x7c,...tee(next),...store,...get(e.post?old:next)]; }
      case 'write': { const tmp=fresh(); return [...lower(e.a),...tee(tmp),...store,...get(tmp)]; }
      case 'add': {
        const a=fresh(), b=fresh(), r=fresh();
        // Signed overflow iff ((a XOR r) AND (b XOR r)) is negative.
        return [...lower(e.a),...set(a),...lower(e.b),...set(b),...get(a),...get(b),0x7c,...set(r),...guard([...get(a),...get(r),0x85,...get(b),...get(r),0x85,0x83,...lit(0n),0x53]),...get(r)];
      }
      case 'eq': return [...lower(e.a),...lower(e.b),0x51];
      case 'if': return [...lower(e.c),0x04,type(e.a)==='i64'?0x7e:0x7f,...lower(e.a),0x05,...lower(e.b),0x0b];
      default: throw Error('unknown lowering');
    }
  }
  const instructions=[...get(0),...store,...lower(root),0x0b];
  const body=[...u(locals?1:0),...(locals?[...u(locals),0x7e]:[]),...instructions];
  return Uint8Array.from([0,97,115,109,1,0,0,0,
    ...sec(1,[1,0x60,2,0x7e,0x7f,1,0x7e]),...sec(3,[1,0]),
    ...sec(6,[1,0x7e,1,0x42,0,0x0b]),...sec(7,[2,...name('run'),0,0,...name('x'),3,0]),
    ...sec(10,[1,...u(body.length),...body])]);
}
const programs=[
  S(1,true),S(1,false),S(-1,true),S(-1,false),
  A(S(1,true),S(1,true)), A(S(1,false),S(-1,true)),
  A(S(-1,true),S(1,false)), A(S(-1,false),S(-1,false)),
  I(F,C(42),S(1,true)), I(F,S(-1,false),C(42)),
  I(E(S(1,true),C(10)),S(-1,false),S(1,false)),
  W(A(S(1,true),C(5))), A(W(C(MAX)),S(1,true)),
  A(S(1,true),C(MAX)), A(S(-1,false),C(MIN)),
  A(S(1,true),W(C(0))), W(I(F,S(-1,true),S(1,false))),
  I(E(X,C(0)),A(S(1,true),S(1,true)),A(S(-1,true),S(-1,true)))
];
const inputs=[...Array.from({length:256},(_,i)=>BigInt(i-128)),MIN,MIN+1n,MIN+2n,MAX-2n,MAX-1n,MAX];
let rng=0x123456789abcdefn;
for(let i=0;i<128;i++){rng=BigInt.asUintN(64,rng*6364136223846793005n+1442695040888963407n);inputs.push(BigInt.asIntN(64,rng));}
let success=0,failed=0;
for(const [i,expr] of programs.entries()) {
  const bytes=emit(expr); assert.ok(WebAssembly.validate(bytes));
  const mod=new WebAssembly.Module(bytes); assert.deepEqual(WebAssembly.Module.imports(mod),[]);
  const g=new WebAssembly.Instance(mod,{}).exports;
  for(const x of inputs)for(const flag of [false,true]){
    const cell={x};let expected, failure=false;
    try {expected=evaluate(expr,cell,flag);}catch(e){assert.ok(e instanceof RangeError);failure=true;}
    if(failure){assert.throws(()=>g.run(x,+flag),WebAssembly.RuntimeError,`program ${i}, input ${x}`);failed++;}
    else{assert.equal(g.run(x,+flag),expected,`program ${i}, input ${x}`);success++;}
    assert.equal(g.x.value,cell.x,`state after program ${i}, input ${x}`);
  }
}
for(const e of [A(F,C(1)),I(C(1),C(2),C(3)),W(F),S(2,true),I(F,C(1),F)])assert.throws(()=>emit(e));
console.log(JSON.stringify({programs:programs.length,inputs:inputs.length,success,failed,total:success+failed,typeRejections:5}));

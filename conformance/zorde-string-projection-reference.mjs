// Host reference only. No compiler, guest, ABI or construction authority.
const MIN=-(1n<<63n), MAX=(1n<<63n)-1n;
const admitted=new Set([0,1,2,3]);
function normalize(clauses,policy){
  if(!admitted.has(policy)) throw Error('unsupported policy');
  if(clauses.length>256) throw Error('reference clause quota');
  let min=0n,max=MAX;
  for(const [op,n] of clauses){
    if(typeof n!=='bigint'||n<MIN||n>MAX) throw Error('bad bound');
    switch(op){
      case 'min_length': if(n<0n)throw Error('negative shorthand'); // fallthrough
      case 'gte': if(n>min)min=n;break;
      case 'max_length': if(n<0n)throw Error('negative shorthand'); // fallthrough
      case 'lte': if(n<max)max=n;break;
      case 'gt': if(n===MAX)throw Error('overflow');if(n+1n>min)min=n+1n;break;
      case 'lt': if(n===MIN)throw Error('overflow');if(n-1n<max)max=n-1n;break;
      case 'eq': if(n>min)min=n;if(n<max)max=n;break;
      default: throw Error('unsupported predicate');
    }
  }
  if(min>max)throw Error('empty interval');
  return {min,max,policy};
}
function raw(op,n,x){
  switch(op){
    case 'gt':return x>n;
    case 'gte':case 'min_length':return x>=n;
    case 'lt':return x<n;
    case 'lte':case 'max_length':return x<=n;
    case 'eq':return x===n;
    default:throw Error('unknown reference operator');
  }
}
function contains(d,x){return x>=d.min&&x<=d.max;}
function entails(a,b){
  return a.min>=b.min&&a.max<=b.max&&
    (b.policy===0||a.policy===b.policy||(b.policy===1&&(a.policy===2||a.policy===3)));
}
function accepts(d,s){
  const n=BigInt([...s].length);
  if(!contains(d,n))return false;
  // Independent finite-alphabet classifier; empty strings vacuously satisfy each policy.
  const allowed=['','ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz','ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'];
  return d.policy===0||[...s].every(ch=>allowed[d.policy].includes(ch));
}
function verify(){
  let normalizations=0,comparisons=0,refusals=0,implications=0,witnesses=0;
  const check=(v,msg)=>{if(!v)throw Error(msg);};
  const refuse=f=>{let failed=false;try{f();}catch{failed=true;}check(failed,'expected refusal');refusals++;};
  const ops=['gt','gte','lt','lte','eq'];
  const atoms=ops.flatMap(op=>Array.from({length:9},(_,i)=>[op,BigInt(i-2)]));
  for(const a of atoms)for(const b of atoms){
    const clauses=[a,b,['lte',6n]];
    const expected=Array.from({length:7},(_,i)=>BigInt(i)).filter(x=>clauses.every(([op,n])=>raw(op,n,x)));
    if(!expected.length){refuse(()=>normalize(clauses,0));continue;}
    const d=normalize(clauses,0);
    check(d.min===expected[0]&&d.max===expected[expected.length-1],'endpoints');
    const reversed=normalize([...clauses].reverse(),0);
    check(d.min===reversed.min&&d.max===reversed.max,'order independence');
    normalizations++;
    for(let i=0n;i<=7n;i++){check(contains(d,i)===expected.includes(i),'membership');comparisons++;}
  }
  const z=normalize([['lt',4n],['gt',1n]],0);
  check(z.min===2n&&z.max===3n,'Z');
  const u=normalize([['min_length',3n],['max_length',32n]],0);
  check(u.min===3n&&u.max===32n,'Username');
  const a=normalize([['min_length',2n],['max_length',20n]],1);
  check(a.min===2n&&a.max===20n&&a.policy===1,'ASCIIName');
  check(normalize([['gt',-1n]],0).min===0n,'redundant negative bound');
  check(normalize([['gt',MAX-1n]],0).min===MAX,'exclusive upper edge');
  check(normalize([['lt',MAX]],0).max===MAX-1n,'exclusive maximum');
  check(normalize([['gte',MIN]],0).min===0n,'lower domain clipping');
  for(const clauses of [[['gt',MAX]],[['lt',MIN]],[['eq',-1n]],[['min_length',-1n]],[['max_length',-1n]],[['ne',2n]],[['where',1n]],[['eq',MAX+1n]],[['eq',MIN-1n]],[['eq',1]]])refuse(()=>normalize(clauses,0));
  for(const p of [-1,4,5,6,7])refuse(()=>normalize([],p));
  const descriptors=[];
  for(let l=0;l<=3;l++)for(let h=l;h<=3;h++)for(let p=0;p<=3;p++)descriptors.push(normalize([['gte',BigInt(l)],['lte',BigInt(h)]],p));
  let strings=[''],front=[''];
  for(let n=1;n<=3;n++){front=front.flatMap(s=>['A','z','0','é','😀'].map(ch=>s+ch));strings.push(...front);}
  for(const from of descriptors)for(const to of descriptors){
    const claimed=entails(from,to);
    let hasCounterexample=false;
    for(const s of strings){const sourceAccepts=accepts(from,s),targetAccepts=accepts(to,s);if(sourceAccepts&&!targetAccepts)hasCounterexample=true;witnesses++;}
    if(claimed)check(!hasCounterexample,'unsound entailment');
    // All conservative false negatives in this finite interval model are empty-only.
    if(!claimed&&!hasCounterexample)check(from.max===0n,'unexpected conservative gap');
    implications++;
  }
  return {normalizations,comparisons,refusals,implications,witnesses,explicitBoundaryChecks:7,scope:'HOST_REFERENCE_ONLY'};
}
const result=verify();
if(typeof console!=='undefined')console.log(JSON.stringify(result));

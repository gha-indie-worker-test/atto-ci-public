// Complete bounded multi-pool ledger histories (up to 8 operations).
// Canonical U64 decimal, empty initial state, one live ledger, opaque unique
// receipt identities. Trusted physical reclaim witness required by adapter.
// No inference from untrusted log events; no incomplete history or liveness proof.
export function check(history,caps,slots) {
 const invalid=reason=>({status:'invalid',reason});
 const U64=18446744073709551615n;
 const isU=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(x)&&BigInt(x)<=U64;
 const int=x=>Number.isSafeInteger(x)&&x>=0;
 const token=x=>typeof x==='string'&&x.length>0&&x.length<=128;
 if(!Array.isArray(caps)||caps.length<1||caps.length>4||!caps.every(isU)||!int(slots)||slots<1||slots>8||!Array.isArray(history)||history.length<1||history.length>8)return invalid('bounds');
 const ids=new Set(),points=new Set();
 for(const e of history){
  if(!e||!token(e.id)||ids.has(e.id)||!int(e.start)||!int(e.end)||e.start>=e.end||points.has(e.start)||points.has(e.end))return invalid('interval');
  ids.add(e.id);points.add(e.start);points.add(e.end);
  if(e.op==='reserve'){
   if(!Array.isArray(e.request)||e.request.length!==caps.length||!e.request.every(x=>x===null||isU(x))||!(e.receipt===null||token(e.receipt)))return invalid('reserve');
  }else if(e.op==='reclaim'){
   if(!token(e.receipt)||typeof e.ok!=='boolean'||e.quiet!==true)return invalid('reclaim');
  }else if(e.op==='snapshot'){
   if(!Array.isArray(e.used)||e.used.length!==caps.length||!e.used.every(isU))return invalid('snapshot');
  }else return invalid('operation');
 }
 const limits=caps.map(BigInt);
 const before=history.map(e=>history.reduce((mask,f,j)=>mask|(f.end<e.start?1<<j:0),0));
 const full=(1<<history.length)-1,memo=new Set();let visited=0;
 function dfs(mask,active,issued){
  if(mask===full)return [];
  const entries=[...active.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0);
  const k=JSON.stringify([mask,entries,[...issued].sort()]);
  if(memo.has(k))return null;memo.add(k);visited++;
  const used=limits.map((_,p)=>entries.reduce((sum,[,v])=>sum+BigInt(v[p]??'0'),0n));
  for(let i=0;i<history.length;i++){
   const bit=1<<i,e=history[i];if((mask&bit)||(before[i]&mask)!==before[i])continue;
   let a=active,b=issued;
   if(e.op==='reserve'){
    const admitted=e.request.some(x=>x!==null)&&active.size<slots&&e.request.every((x,p)=>BigInt(x??'0')<=limits[p]-used[p]);
    if(admitted!== (e.receipt!==null)|| (admitted&&issued.has(e.receipt)))continue;
    if(admitted){a=new Map(active);a.set(e.receipt,e.request);b=new Set(issued);b.add(e.receipt);}
   }else if(e.op==='reclaim'){
    if(active.has(e.receipt)!==e.ok)continue;
    if(e.ok){a=new Map(active);a.delete(e.receipt);}
   }else if(!e.used.every((x,p)=>BigInt(x)===used[p]))continue;
   const suffix=dfs(mask|bit,a,b);if(suffix!==null)return [e.id,...suffix];
  }
  return null;
 }
 const witness=dfs(0,new Map(),new Set());
 return witness===null?{status:'nonlinearizable',visited}:{status:'linearizable',witness,visited};
}
function test(check){
 const M='18446744073709551615',caps=[M,'7'],assert=(b,m)=>{if(!b)throw Error(m)};
 const r=(id,start,end,request,receipt)=>({id,start,end,op:'reserve',request,receipt});
 const a=(id,start,end,receipt,ok=true,quiet=true)=>({id,start,end,op:'reclaim',receipt,ok,quiet});
 const s=(id,start,end,used)=>({id,start,end,op:'snapshot',used});
 const positive=[
  [r('r',0,1,[M,'7'],'t'),s('s',2,3,[M,'7']),a('a',4,5,'t'),s('z',6,7,['0','0'])],
  [r('r',0,5,[M,'7'],'t'),s('s',1,2,['0','0'])],
  [r('r',0,5,[M,'7'],'t'),s('s',1,2,[M,'7'])],
  [r('r',0,1,['0',null],'t'),r('b',2,3,[null,'0'],null),a('a',4,5,'t')],
  [r('r',0,1,[M,'7'],'t'),a('a',2,5,'t'),r('b',3,4,[M,'7'],'t2')],
  [r('r',0,1,[null,null],null)]
 ];
 const negative=[
  [r('r',0,5,[M,'7'],'t'),s('s',1,2,[M,'0'])],
  [r('r',0,1,['0',null],'t'),r('b',2,3,[null,'0'],'u')],
  [r('r',0,1,[M,'7'],'t'),a('a',2,3,'t'),r('b',4,5,[M,'7'],'t')],
  [r('r',0,1,[M,'7'],'t'),a('a',2,3,'foreign')],
  [r('r',0,1,[M,'7'],'t'),a('a',2,3,'t'),a('b',4,5,'t')],
  [r('r',0,1,[M,'7'],'t'),s('s',2,3,['0','0'])],
  [r('r',0,1,[null,null],'t')]
 ];
 const malformed=[[r('r',0,1,['18446744073709551616',null],'t')],[r('r',0,1,['01',null],'t')],[r('r',0,1,[1,null],'t')],[a('a',0,1,'t',true,false)],[s('s',0,0,['0','0'])]];
 for(const h of positive)assert(check(h,caps,1).status==='linearizable','positive');
 for(const h of negative)assert(check(h,caps,1).status==='nonlinearizable','negative');
 for(const h of malformed)assert(check(h,caps,1).status==='invalid','malformed');
 // Independent three-operation oracle: two fully overlapping reservations
 // and an observer. Enumerate all six orders with integer arithmetic.
 const perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
 const requests=[[null,null],['0',null],[M,'0'],['1','7'],[null,'7'],[null,'0']];
 let generated=0;
 for(const x of requests)for(const y of requests)for(const p of ['0','1',M])for(const q of ['0','7'])for(const slots of [1,2])for(const aok of [false,true])for(const bok of [false,true]){
  const h=[r('a',0,5,x,aok?'a':null),r('b',1,4,y,bok?'b':null),s('s',2,3,[p,q])];
  const want=perms.some(order=>{
   let used=[0n,0n],n=0;
   for(const i of order){if(i===2){if(used[0]!==BigInt(p)||used[1]!==BigInt(q))return false;continue;}
    const v=i===0?x:y,ok=i===0?aok:bok;
    const next=used.map((u,j)=>u+BigInt(v[j]??'0'));
    const can=v.some(z=>z!==null)&&n<slots&&next[0]<=BigInt(M)&&next[1]<=7n;
    if(can!==ok)return false;if(can){used=next;n++;}
   }return true;
  });
  assert((check(h,caps,slots).status==='linearizable')===want,'oracle divergence');generated++;
 }
 return {positive:positive.length,negative:negative.length,malformed:malformed.length,generated};
}
console.log(JSON.stringify(test(check)));

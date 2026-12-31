// Bounded reference checker for complete invocation/response histories.
// Sequential spec: empty single-domain ledger; atomic admission, terminal,
// physical settlement, close. Logical timestamps unique and totally ordered.
// No runtime instrumentation, authentication, actual quiescence or fairness proof.
// Histories with incomplete operations are outside this contract; reject them.
export function check(history, limits={items:2,bytes:3}) {
 // Complete bounded histories, numeric logical timestamps (not wall-clock).
 const invalid=reason=>({status:'invalid',reason});
 const int=x=>Number.isSafeInteger(x)&&x>=0;
 if(!Array.isArray(history)||history.length<1||history.length>8||!int(limits.items)||!int(limits.bytes))return invalid('bounds');
 const ids=new Set(), points=new Set();
 for(const e of history){
   if(!e||typeof e.id!=='string'||!e.id||ids.has(e.id)||!int(e.start)||!int(e.end)||e.start>=e.end||points.has(e.start)||points.has(e.end)||!['admit','terminal','settle','close'].includes(e.op)||typeof e.ok!=='boolean')return invalid('shape');
   ids.add(e.id);points.add(e.start);points.add(e.end);
   if(e.op!=='close'&&(typeof e.slot!=='string'||!e.slot||!int(e.g)||e.g===0||!int(e.w)))return invalid('identity');
   if(e.op==='settle'&&typeof e.quiet!=='boolean')return invalid('quiescence');
 }
 const before=history.map(e=>history.reduce((mask,f,j)=>mask|(f.end<e.start?1<<j:0),0));
 const full=(1<<history.length)-1, memo=new Set();let visited=0;
 function apply(s,e){
   const t={closed:s.closed,active:{...s.active},high:{...s.high}};
   // Map keys prefixed to avoid special JavaScript object property names.
   const k='slot:'+e.slot,x=t.active[k],prev=t.high[k]??0;
   const entries=Object.values(t.active), bytes=entries.reduce((n,v)=>n+BigInt(v.w),0n);
   let ok=false;
   switch(e.op){
     case 'admit':
       ok=!t.closed&&!x&&e.g>prev&&entries.length<limits.items&&BigInt(e.w)<=BigInt(limits.bytes)-bytes;
       if(ok){t.active[k]={g:e.g,w:e.w,terminal:false};t.high[k]=e.g;}break;
     case 'terminal':
       ok=!!x&&x.g===e.g&&x.w===e.w&&!x.terminal;
       if(ok)t.active[k]={...x,terminal:true};break;
     case 'settle':
       ok=!!x&&x.g===e.g&&x.w===e.w&&x.terminal&&e.quiet;
       if(ok)delete t.active[k];break;
     case 'close':ok=!t.closed;if(ok)t.closed=true;break;
   }
   return e.ok===ok?t:null;
 }
 function dfs(mask,s){
   if(mask===full)return [];
   const canonical=o=>Object.entries(o).sort(([a],[b])=>a<b?-1:a>b?1:0);
   const key=JSON.stringify([mask,s.closed,canonical(s.active),canonical(s.high)]);
   if(memo.has(key))return null;memo.add(key);visited++;
   for(let i=0;i<history.length;i++){const bit=1<<i;if((mask&bit)||(before[i]&mask)!==before[i])continue;
     const t=apply(s,history[i]);if(!t)continue;const suffix=dfs(mask|bit,t);
     if(suffix!==null)return [history[i].id,...suffix];
   }return null;
 }
 const witness=dfs(0,{closed:false,active:{},high:{}});
 return witness===null?{status:'nonlinearizable',visited}:{status:'linearizable',witness,visited};
}
function test(check){
 const assert=(b,m)=>{if(!b)throw Error(m)};
 const ev=(id,op,start,end,ok,slot='a',g=1,w=2,quiet=true)=>({id,op,start,end,ok,slot,g,w,quiet});
 const a=ev('a','admit',0,1,true),c=ev('c','terminal',2,3,true),s=ev('s','settle',4,5,true);
 const positives=[
 [a,c,s],
 [ev('a','admit',0,3,true),ev('b','admit',1,2,false,'b',1,2)],
 [a,c,ev('b','admit',4,7,true,'b',1,2),ev('s','settle',5,6,true)],
 [a,c,ev('z','close',4,5,true),ev('s','settle',6,7,true)],
 [a,c,s,ev('b','admit',6,7,true,'a',2,0)]
 ];
 const negatives=[
 [ev('a','admit',0,3,true),ev('b','admit',1,2,true,'b',1,2)],
 [a,c,ev('b','admit',4,5,true,'b',1,2),ev('s','settle',6,7,true)],
 [a,ev('s','settle',2,3,true)],
 [a,c,ev('s','settle',4,5,true,'a',1,2,false)],
 [a,c,s,ev('b','admit',6,7,true,'a',1,0)],
 [ev('z','close',0,1,true),ev('a','admit',2,3,true)],
 [a,c,s,ev('s2','settle',6,7,true)]
 ];
 for(const h of positives)assert(check(h).status==='linearizable','positive '+JSON.stringify(h));
 for(const h of negatives)assert(check(h).status==='nonlinearizable','negative '+JSON.stringify(h));
 const malformed=[[],[a,a],[{...a,end:0}],[{...a,w:-1}],[{...a,ok:'yes'}],Array.from({length:9},(_,i)=>ev(String(i),'close',2*i,2*i+1,true))];
 for(const h of malformed)assert(check(h).status==='invalid','malformed');
 // Independently derive the legal result combinations for two overlapping
 // admissions from an empty ledger, across item and byte limits and zero weights.
 let generated=0;
 for(let items=0;items<=2;items++)for(let bytes=0;bytes<=3;bytes++)for(let x=0;x<=3;x++)for(let y=0;y<=3;y++)for(const overlap of [false,true])for(const aok of [false,true])for(const bok of [false,true]){
   const fits=(n,b,w)=>n<items&&w<=bytes-b;
   const ab=()=>{const p=fits(0,0,x);return p===aok&&fits(p?1:0,p?x:0,y)===bok;};
   const ba=()=>{const p=fits(0,0,y);return p===bok&&fits(p?1:0,p?y:0,x)===aok;};
   const h=[ev('a','admit',0,overlap?3:1,aok,'a',1,x),ev('b','admit',overlap?1:2,overlap?2:3,bok,'b',1,y)];
   const want=ab()||(overlap&&ba());
   assert((check(h,{items,bytes}).status==='linearizable')===want,'oracle divergence');generated++;
 }
 return {positive:positives.length,negative:negatives.length,malformed:malformed.length,generated};
}
console.log(JSON.stringify(test(check)));

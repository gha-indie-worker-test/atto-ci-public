// Two concurrent clients, immutable snapshots, strong versioned CAS.
// Exhaustive histories within this finite operation/state domain, not a runtime proof.
const max=2,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const reject=s=>({s,reply:"rejected"});
function spec(s,o){
 if(o.g!==s.g)return reject(s);
 if(o.k==="publish"&&s.slots[o.i]===-1){let slots=s.slots.slice();slots[o.i]=o.v;return {s:{...s,slots},reply:"published"};}
 if(o.k==="observe"&&!s.seen&&s.slots.every(v=>v!==-1))return {s:{...s,seen:true},reply:"observed:"+s.slots.join(",")};
 if(o.k==="restart"&&s.seen&&s.g<max)return {s:{g:s.g+1,slots:[-1,-1],seen:false},reply:"restarted"};
 return reject(s);
}
function proposal(s,o,m){
 if(m!=="ignoreGeneration"&&o.g!==s.g)return reject(s);
 switch(o.k){
 case "publish":{if(s.slots[o.i]>=0)return reject(s);let slots=[...s.slots];slots[o.i]=o.v;return {s:{g:s.g,slots,seen:s.seen},reply:"published"};}
 case "observe":if(s.seen||(m!=="earlyObserve"&&s.slots.includes(-1)))return reject(s);return {s:{g:s.g,slots:s.slots,seen:true},reply:"observed:"+s.slots.join(",")};
 case "restart":if(!s.seen||s.g>=max)return reject(s);return {s:{g:s.g+1,slots:[-1,-1],seen:false},reply:"restarted"};
 }
 throw Error("unknown op");
}
function explore(initial,ops,mode){
 let histories=0,violations=0,retries=0,steps=0;
 const fresh=()=>({phase:0,reply:null,snap:null,proposed:null});
 function visit(s,version,t,order){
  if(t.every(x=>x.phase===3)){
   histories++;
   let ok=false;
   for(const pair of [[0,1],[1,0]]){
    if(order!==-1&&pair[0]!==order)continue;
    let a=spec(initial,ops[pair[0]]),b=spec(a.s,ops[pair[1]]);
    if(a.reply===t[pair[0]].reply&&b.reply===t[pair[1]].reply&&eq(b.s,s)){ok=true;break;}
   }
   if(!ok)violations++;
   return;
  }
  for(let i=0;i<2;i++){
   const old=t[i];if(old.phase===3)continue;
   steps++;let u=t.slice(),other=t[1-i],ord=order;
   if(old.phase===0||old.phase===2){
    if(old.phase===0&&other.phase===3)ord=1-i;
    let p=proposal(s,ops[i],mode);
    u[i]=p.reply==="rejected"?{...old,phase:3,reply:p.reply}:{...old,phase:1,snap:version,proposed:p};
    visit(s,version,u,ord);
   }else{
    if(version===old.snap||mode==="blindCAS"){
      u[i]={...old,phase:3,reply:old.proposed.reply};
      visit(old.proposed.s,version+1,u,ord);
    }else{
      retries++;u[i]={...old,phase:2,snap:null,proposed:null};visit(s,version,u,ord);
    }
   }
  }
 }
 visit(initial,0,[fresh(),fresh()],-1);
 return {histories,violations,retries,steps};
}
const totals={};let states=0,pairs=0;
for(const m of ["baseline","blindCAS","ignoreGeneration","earlyObserve"])totals[m]={histories:0,violations:0,retries:0,steps:0};
for(let g=0;g<=max;g++)for(let a=-1;a<=2;a++)for(let b=-1;b<=2;b++)for(const seen of [false,true]){
 if(seen&&(a<0||b<0))continue;
 const s={g,slots:[a,b],seen};states++;
 const ops=[];
 for(let i=0;i<2;i++)for(let v=0;v<3;v++)ops.push({k:"publish",g,i,v});
 ops.push({k:"observe",g},{k:"restart",g},{k:"publish",g:g-1,i:0,v:1},{k:"publish",g:g+1,i:1,v:2},{k:"observe",g:g-1},{k:"restart",g:g-1});
 for(const x of ops)for(const y of ops){
  pairs++;
  for(const m of Object.keys(totals)){
   const z=explore(s,[x,y],m);
   for(const k of Object.keys(z))totals[m][k]+=z[k];
  }
 }
}
if(states!==75||pairs!==10800||totals.baseline.violations!==0||totals.baseline.retries===0||Object.entries(totals).some(([m,t])=>m!=="baseline"&&t.violations===0))throw Error("incomplete or non-linearizable model "+JSON.stringify(totals));
console.log(JSON.stringify({states,pairs,...totals}));

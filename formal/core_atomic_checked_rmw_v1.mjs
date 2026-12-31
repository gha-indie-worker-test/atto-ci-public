// Checked fetch_add/sub SC CAS-loop reference; abstract operations, not guest lowering.
function checkModel(bits, initial, ops, mutant="none"){
 const lo=-(2**(bits-1)),hi=2**(bits-1)-1, wrap=x=>((x-lo)%(hi-lo+1)+(hi-lo+1))%(hi-lo+1)+lo;
 const start={v:initial,pc:[0,0],old:[null,null],desired:[null,null],log:[]};
 const q=[start],seen=new Set([JSON.stringify(start)]);let edges=0,failures=0,retries=0,done=0;
 for(let i=0;i<q.length;i++){
  const s=q[i]; if(s.pc.every(x=>x===2))done++;
  for(let a=0;a<2;a++){
   if(s.pc[a]===2)continue;
   const t=JSON.parse(JSON.stringify(s)), [kind,delta]=ops[a];
   if(s.pc[a]===0){
    const old=s.v,next=kind==="add"?old+delta:old-delta;
    if(next<lo||next>hi){
     if(mutant==="wrap"){t.v=wrap(next);t.log.push([a,"success",old,t.v]);}
     else t.log.push([a,"overflow",old,old]);
     t.pc[a]=2;failures++;
    }else{t.old[a]=old;t.desired[a]=next;t.pc[a]=1;}
   }else if(s.v===s.old[a]||mutant==="stale_publish"){
    t.v=s.desired[a];t.log.push([a,"success",s.old[a],t.v]);t.pc[a]=2;
   }else{t.pc[a]=0;t.old[a]=null;t.desired[a]=null;retries++;}
   edges++;
   // Independent sequential replay, with operation identities and signed bounds.
   let value=initial,valid=true;const ids=new Set();
   for(const [id,status,old,next] of t.log){
    const [op,d]=ops[id], mathem=op==="add"?value+d:value-d,overflow=mathem<lo||mathem>hi;
    if(ids.has(id)||old!==value||status!==(overflow?"overflow":"success")||next!==(overflow?value:mathem)){valid=false;break;}
    ids.add(id);value=next;
   }
   if(!valid||value!==t.v)return {bits,initial,ops,mutant,bad:true,log:t.log,states:q.length,edges};
   const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push(t);}
  }
 }
 return {states:q.length,edges,failures,retries,done,bad:false};
}
function verifyChecked(){
 const total={cases:0,states:0,edges:0,overflow:0,retries:0,terminal:0};
 for(const bits of [2,3]){
  const lo=-(2**(bits-1)),hi=2**(bits-1)-1;
  for(let initial=lo;initial<=hi;initial++)for(const a of ["add","sub"])for(const b of ["add","sub"])
   for(let da=lo;da<=hi;da++)for(let db=lo;db<=hi;db++){
    const r=checkModel(bits,initial,[[a,da],[b,db]]);
    if(r.bad||!r.done)throw Error(JSON.stringify(r));
    total.cases++;total.states+=r.states;total.edges+=r.edges;total.overflow+=r.failures;total.retries+=r.retries;total.terminal+=r.done;
   }
 }
 const controls=[checkModel(3,3,[["add",1],["sub",1]],"wrap"),checkModel(3,0,[["add",1],["add",1]],"stale_publish")];
 if(controls.some(r=>!r.bad)||!total.overflow||!total.retries)throw Error("negative control or reachability failed");
 // Independent exact i64 arithmetic edge checks (mathematical BigInt).
 const lo=-(1n<<63n),hi=(1n<<63n)-1n;
 const cases=[[hi,1n,"add",true],[lo,1n,"sub",true],[0n,lo,"sub",true],[lo,lo,"sub",false],[hi,-1n,"add",false],[0n,lo,"add",false]];
 for(const [v,d,op,expect] of cases){const x=op==="add"?v+d:v-d;if((x<lo||x>hi)!==expect)throw Error("i64 bound");}
 return {...total,i64BoundaryCases:cases.length,controls};
}
console.log(JSON.stringify(verifyChecked()));

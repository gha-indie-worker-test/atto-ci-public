// Abstract atomic operations; no production runtime, thread or liveness claim.
function verifyReservation(){
  const assert=(v,msg)=>{if(!v)throw Error(msg)};
  const configs=[[1,3,1,2],[2,5,1,3],[3,4,1,2]];
  const results=[];
  for(const [slots,budget,reserve,maxGen] of configs){
    const owners=[1,2], free=s=>budget-reserve-s.reduce((n,x)=>n+x[2],0);
    const start=Array.from({length:slots},()=>[0,0,0]);
    const key=JSON.stringify;
    const cmds=[];
    for(let i=0;i<slots;i++)for(let o=0;o<=2;o++){
      for(let a=0;a<=budget;a++)cmds.push(["reserve",i,o,a,i]);
      for(let t=0;t<slots;t++)for(let g=0;g<=maxGen;g++)cmds.push(["release",i,o,g,t]);
    }
    function step(s,[op,i,o,a,t],mut=""){
      const [g,owner,amount]=s[i];let y;
      if(op==="reserve"){
        if(owner||o===0||a===0||(g===maxGen&&mut!=="wrap")||a>(mut==="ignore_other_capacity"?budget-reserve:free(s)))return null;
        y=[(g+1)%(maxGen+1),o,a];
      }else{
        if(!owner||(o!==owner&&mut!=="ignore_owner")||(g!==a&&mut!=="ignore_generation")||(i!==t&&mut!=="ignore_slot"))return null;
        y=[g,0,0];
      }
      return s.map((x,j)=>i===j?y:x);
    }
    function oracle(s){
      const allow=new Set();
      for(let i=0;i<slots;i++){
        const [g,o,a]=s[i];
        if(a>0)allow.add(key(["release",i,o,g,i]));
        else if(g<maxGen)for(const who of owners)for(let q=1;q<=free(s);q++)allow.add(key(["reserve",i,who,q,i]));
      }
      return allow;
    }
    const queue=[start],seen=new Set([key(start)]),mutations=new Set(),expectedMut=["wrap","ignore_owner","ignore_generation","ignore_slot","ignore_other_capacity"];
    let transitions=0,accepted=0;
    for(let k=0;k<queue.length;k++){
      const s=queue[k], legal=oracle(s);
      assert(free(s)>=0,"capacity");
      for(const [g,o,a] of s)assert(g>=0&&g<=maxGen&&(o===0)===(a===0)&&a>=0&&(a===0||g>0),"slot invariant");
      for(const c of cmds){
        transitions++;
        const [op,i,o,a,t]=c,out=step(s,c);
        assert(Boolean(out)===legal.has(key(c)),"independent admission oracle disagreement");
        if(out){
          accepted++;
          assert(out.every((x,j)=>j===i||key(x)===key(s[j])),"other slot changed");
          if(op==="reserve"){
            assert(out[i][0]===s[i][0]+1&&free(out)===free(s)-a,"reserve accounting");
            const released=step(out,["release",i,o,out[i][0],i]);
            assert(released&&free(released)===free(s)&&step(released,["release",i,o,out[i][0],i])===null,"release and duplicate");
          }else assert(free(out)===free(s)+s[i][2]&&out[i][0]===s[i][0],"release accounting");
          const id=key(out);if(!seen.has(id)){seen.add(id);queue.push(out)}
        }else for(const m of expectedMut)if(!mutations.has(m)&&step(s,c,m))mutations.add(m);
      }
    }
    const applicable=slots===1?expectedMut.filter(m=>m!=="ignore_slot"&&m!=="ignore_other_capacity"):expectedMut;
    assert(applicable.every(m=>mutations.has(m)),"missing mutation witness");
    results.push({slots,budget,reserve,maxGen,states:seen.size,commands:cmds.length,transitions,accepted,denied:transitions-accepted,mutations:[...mutations].sort()});
  }
  return results;
}
const results=verifyReservation();
for(const r of results) console.log(JSON.stringify(r));
console.log('MULTI_SLOT_RESERVATION_PASS');

// Bounded native execution stack and top-only authority model.
function verify(){
 const init={phase:[0,0],stacks:[[],[]],next:1,total:0};
 const key=JSON.stringify,check=(b,m)=>{if(!b)throw Error(m)};
 const ops=[];for(let e=0;e<2;e++){for(const op of ["begin","push","suspend","resume","finish","cancel"])ops.push({e,op});for(let serial=1;serial<=4;serial++)for(let owner=0;owner<2;owner++)ops.push({e,op:"pop",serial,owner});}
 function step(s,a,m=""){
  const n=JSON.parse(key(s)),e=a.e,p=s.phase[e],st=s.stacks[e];
  switch(a.op){
   case "begin":if(p!==0)return null;n.phase[e]=1;break;
   case "push":if(p!==1||s.next>4||s.total===3)return null;n.stacks[e].push(s.next);n.next++;n.total++;break;
   case "suspend":if(p!==1)return null;n.phase[e]=2;break;
   case "resume":if(p!==2)return null;n.phase[e]=1;break;
   case "finish":if(p!==1||st.length)return null;n.phase[e]=0;break;
   case "cancel":if(!p)return null;n.phase[e]=0;n.total-=st.length;n.stacks[e]=[];break;
   case "pop":{
    if((p!==1&&!(m==="waiting-pop"&&p===2))||(!st.length))return null;
    if(a.owner!==e&&m!=="foreign")return null;
    const i=m==="non-lifo"?st.indexOf(a.serial):st.length-1;
    if(i<0||st[i]!==a.serial)return null;n.stacks[e].splice(i,1);n.total--;break;}
   default:return null;
  }return n;
 }
 const q=[init],seen=new Set([key(init)]),mutants={"waiting-pop":0,foreign:0,"non-lifo":0};let checks=0,accepted=0,denied=0,cancel=0,suspend=0;
 for(let k=0;k<q.length;k++){const s=q[k];for(const a of ops){checks++;const n=step(s,a);
 if(n){accepted++;check(n.total===n.stacks[0].length+n.stacks[1].length&&n.total<=3,"accounting");check(n.phase.every((p,e)=>p!==0||!n.stacks[e].length),"retirement");check(key(n.stacks[1-a.e])===key(s.stacks[1-a.e]),"sibling isolation");if(a.op==="pop")check(s.phase[a.e]===1&&a.owner===a.e&&s.stacks[a.e].at(-1)===a.serial,"top authority");if(a.op==="cancel")cancel++;if(a.op==="suspend")suspend++;const z=key(n);if(!seen.has(z)){seen.add(z);q.push(n);}}else if(a.op==="pop")denied++;
 for(const m of Object.keys(mutants))if(!n&&step(s,a,m))mutants[m]++;
 }}
 check(Object.values(mutants).every(x=>x>0),"controls");return {states:seen.size,checks,accepted,denied,cancel,suspend,mutants,scope:"two execution stacks, four globally unique frame serials, three unit frames; execution-slot reuse authority and physical quiescence assumed, serialized abstract model"};
}
console.log(JSON.stringify(verify()));

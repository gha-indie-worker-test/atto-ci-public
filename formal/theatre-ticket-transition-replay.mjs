const init={closed:false,free:[1,1],slots:[{epoch:0,phase:0,mask:0},{epoch:0,phase:0,mask:0}]};
const bit=(m,i)=>Boolean(m&(1<<i));
const key=s=>[+s.closed,...s.free,...s.slots.flatMap(p=>[p.epoch,p.phase,p.mask])].join(',');
function step(s,[op,slot,epoch,arg]){
 const t=structuredClone(s),p=t.slots[slot];let r='REJECTED';
 const refund=m=>{for(let i=0;i<2;i++)if(bit(m,i))t.free[i]++;};
 if(op==='close'){if(!s.closed){t.closed=true;r='CLOSED';}}
 else if(op==='reserve'){if(!s.closed&&p.phase===0&&p.epoch<2&&[1,2,3].includes(arg)&&t.free.every((v,i)=>!bit(arg,i)||v>0)){p.epoch++;p.phase=1;p.mask=arg;for(let i=0;i<2;i++)if(bit(p.mask,i))t.free[i]--;r='RESERVED';}}
 else if(p.epoch===epoch){if(op==='commit'&&p.phase===1&&!s.closed){p.phase=2;r='COMMITTED';}if(op==='cancel'&&p.phase===1){refund(p.mask);p.phase=0;p.mask=0;r='CANCELLED';}if(op==='settle'&&p.phase===2&&bit(p.mask,arg)){refund(1<<arg);p.mask&=~(1<<arg);if(!p.mask)p.phase=0;r=s.closed?'DISCARDED':'DELIVERED';}}
 return {t,r};
}
const actions=[['close',0,0,0]];for(let i=0;i<2;i++){for(let m=1;m<=3;m++)actions.push(['reserve',i,0,m]);for(let e=1;e<=3;e++){for(const op of ['commit','cancel','recycle'])actions.push([op,i,e,0]);for(let j=0;j<2;j++)actions.push(['settle',i,e,j]);}}
const todo=[init],seen=new Set([key(init)]),rows=[];for(let i=0;i<todo.length;i++)for(const a of actions){const s=todo[i],{t,r}=step(s,a);rows.push(`${key(s)}|${a.join(',')}|${r}|${key(t)}`);if(!seen.has(key(t))){seen.add(key(t));todo.push(t);}}
if(seen.size!==226||rows.length!==8362)throw Error('unexpected coverage');console.log(rows.sort().join('\n'));

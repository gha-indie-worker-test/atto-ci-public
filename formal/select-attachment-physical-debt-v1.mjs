// MODEL_ONLY: candidate serialized two-arm protocol, not a concrete runtime proof.
// An admitted attachment owes arm and retirement; an in-flight notification
// owes drain even after logical loss. Settlement/reclaim require zero debt.
function explore(mut="") {
 const init={win:0,consumed:0,delivered:0,reclaimed:0,arms:[{start:0,arm:0,ready:0,notice:0,retired:0},{start:0,arm:0,ready:0,notice:0,retired:0}]};
 const events=["start0","start1","ready0","ready1","arm0","arm1","commit0","commit1","drain0","drain1","retire0","retire1","cancel","settle","reclaim"];
 const q=[[init,[]]],seen=new Set([JSON.stringify(init)]);let edges=0,late=0,noticeDebt=0;
 const debt=s=>s.arms.some(a=>a.start&&(!a.arm||!a.retired||a.notice));
 for(let i=0;i<q.length;i++){const [s,tr]=q[i];for(const e of events){
   const n=JSON.parse(JSON.stringify(s));edges++;
   if(s.reclaimed)continue;
   const k=Number(e.slice(-1)),a=n.arms[k],p=s.arms[k];
   if(e.startsWith("start")&&!p.start&&!s.win)a.start=1;
   if(e.startsWith("ready")&&p.start&&!p.retired&&!p.ready){a.ready=1;a.notice=1;}
   if(e.startsWith("arm")&&p.start&&!p.arm){a.arm=1;if(s.win&&s.win!==k+1)late++;}
   if(e.startsWith("commit")&&p.notice&&p.ready&&(!s.win||mut==="loser-commit")&&!p.retired){n.win=k+1;if(k===1)n.consumed++;}
   if(e.startsWith("drain")&&p.notice)a.notice=0;
   if(e.startsWith("retire")&&s.win&&p.arm&&!p.retired)a.retired=1;
   if(e==="cancel"&&!s.win)n.win=3;
   if(e==="settle"&&s.win&&!s.delivered&&(!debt(s)||mut==="early-settle"||(mut==="ignore-notice"&&!s.arms.some(a=>a.start&&(!a.arm||!a.retired)))))n.delivered=1;
   if(e==="reclaim"&&(s.delivered||mut==="early-reclaim"))n.reclaimed=1;
   if(s.win&&s.arms.some(a=>a.notice))noticeDebt++;
   let bad=null;
   if(s.win&&s.win!==n.win)bad="terminal decision immutable";
   if(n.consumed!==Number(n.win===2))bad="only channel winner consumes";
   if(n.delivered&&(!n.win||debt(n)))bad="settlement waits for all attachment, revocation and callback debts";
   if(n.reclaimed&&(!n.delivered||debt(n)))bad="reclaim requires settlement and quiescence";
   if(bad)return {bad,trace:[...tr,e],states:seen.size,edges};
   const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push([n,[...tr,e]])}
 }}
 return {states:seen.size,edges,late,noticeDebt};
}
const base=explore();if(base.bad||!base.late||!base.noticeDebt)throw Error(JSON.stringify(base));const mutants={};for(const m of ["loser-commit","early-settle","ignore-notice","early-reclaim"]){const x=explore(m);if(!x.bad)throw Error("undetected "+m);mutants[m]=x;}console.log(JSON.stringify({base,mutants}));

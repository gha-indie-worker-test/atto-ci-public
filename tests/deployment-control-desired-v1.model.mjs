function verify(){
 const start={revision:1,target:1,pending:null,boot:0,group:0,actual:0,next:1};
 const events=[];for(let rev=1;rev<=3;rev++)for(let target=0;target<=1;target++)events.push({type:"set",rev,target});
 for(const type of ["reserve","recover","reboot","advance","accept","settle","wrong-key","stale-generation"])events.push({type});
 function step(s,e,defect){const n=JSON.parse(JSON.stringify(s));const p=s.pending;let out="NOOP";
 switch(e.type){
 case "set":if(s.revision<3&&(e.rev===s.revision||defect==="stale-cas")){n.revision++;n.target=e.target;if(defect==="overwrite")n.pending=null;out="SET";}break;
 case "reserve":if(!p&&s.target!==s.actual&&s.next<=3){n.pending={revision:s.revision,target:s.target,boot:s.boot,group:s.group,key:s.next,accepted:false};n.next++;out="RESERVED";}else if(p)out="RECOVER";break;
 case "recover":if(p){out="RECOVER";if(defect==="rotate")n.pending.key=s.next;}break;
 case "reboot":if(s.boot===0){n.boot=1;n.group=0;}break;
 case "advance":if(p&&p.accepted&&s.boot===p.boot&&s.group<2){n.group++;n.actual=p.target;}break;
 case "accept":if(p&&s.boot===p.boot)n.pending.accepted=true;break;
 case "settle":if(p&&((p.accepted&&s.boot===p.boot&&s.group>p.group&&s.actual===p.target)||defect==="premature")){n.pending=null;out="SETTLED";}break;
 case "wrong-key":case "stale-generation":break;
 }return [n,out];}
 function check(defect){const queue=[[start,[]]],seen=new Set([JSON.stringify(start)]);let transitions=0;for(let i=0;i<queue.length;i++){const [s,path]=queue[i];for(const e of events){const [n,out]=step(s,e,defect);transitions++;const p=s.pending;let ok=true;
 if(e.type==="set"){if(e.rev!==s.revision&&out==="SET")ok=false;if(JSON.stringify(n.pending)!==JSON.stringify(p))ok=false;}
 if((e.type==="reserve"||e.type==="recover")&&p&&JSON.stringify(n.pending)!==JSON.stringify(p))ok=false;
 if(p&&!n.pending&&(e.type!=="settle"||!p.accepted||s.boot!==p.boot||s.group<=p.group||s.actual!==p.target))ok=false;
 if(["wrong-key","stale-generation"].includes(e.type)&&JSON.stringify(n)!==JSON.stringify(s))ok=false;
 if(!ok)return {states:seen.size,transitions,counterexample:[...path,e]};
 const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push([n,[...path,e]]);}
 }}return {states:seen.size,transitions,counterexample:null};}
 const reference=check(null),controls={};for(const defect of ["stale-cas","overwrite","rotate","premature"])controls[defect]=check(defect);if(reference.counterexample||Object.values(controls).some(x=>!x.counterexample))throw Error("model failed");return {reference,controls};
}
console.log(JSON.stringify(verify()));

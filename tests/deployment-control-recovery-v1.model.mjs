function verify(){
const start={records:[0,0],effects:[false,false]};
const events=[];for(let k=0;k<2;k++){for(const kind of ["intent","effect","receipt","fail","lookup","unauthorized","mismatch"])events.push({kind,k});}
function step(s,e,defect){const n=JSON.parse(JSON.stringify(s));const k=e.k;let out="NO_CHANGE";
switch(e.kind){case "intent":if(!s.records[k])n.records[k]=1;break;
case "effect":if(s.records[k]===1)n.effects[k]=true;break;
case "receipt":if(s.records[k]===1&&s.effects[k])n.records[k]=2;break;
case "fail":if(s.records[k]===1&&!s.effects[k])n.records[k]=3;break;
case "lookup":if(defect==="create"&&!s.records[k])n.records[k]=1;out=s.records[k]?"RECORD_"+(defect==="wrong_key"?1-k:k)+"_"+s.records[k]:"UNKNOWN";break;
case "unauthorized":out=defect==="leak"&&s.records[k]?"RECORD_"+k+"_"+s.records[k]:"UNAUTHORIZED";break;
case "mismatch":out="MISMATCH";break;}
return [n,out];}
function check(defect){const queue=[[start,[]]],seen=new Set([JSON.stringify(start)]);let transitions=0;for(let i=0;i<queue.length;i++){const [s,path]=queue[i];for(const e of events){const [n,out]=step(s,e,defect);transitions++;const k=e.k;let ok=true;if(["lookup","unauthorized","mismatch"].includes(e.kind)){const expected=e.kind==="unauthorized"?"UNAUTHORIZED":e.kind==="mismatch"?"MISMATCH":s.records[k]?"RECORD_"+k+"_"+s.records[k]:"UNKNOWN";ok=JSON.stringify(n)===JSON.stringify(s)&&out===expected;}for(let j=0;j<2;j++){if(n.records[j]===2&&!n.effects[j]||n.records[j]===3&&n.effects[j])ok=false;}if(!ok)return {states:seen.size,transitions,counterexample:[...path,e]};const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);queue.push([n,[...path,e]]);}}}return {states:seen.size,transitions,counterexample:null};}
const reference=check(null),create=check("create"),wrong_key=check("wrong_key"),leak=check("leak");if(reference.counterexample||!create.counterexample||!wrong_key.counterexample||!leak.counterexample)throw Error("verification failed");return {reference,create,wrong_key,leak};}
console.log(JSON.stringify(verify()));

// Abstract bounded compatibility model: all live clients can route to all live servers.
// Checks both request and reply schema directions; not a wire-codec or network proof.
function verifyBidirectionalCompatibility(){
 const clients=[{request:1,replyMask:1},{request:1,replyMask:3},{request:2,replyMask:2}];
 const servers=[{requestMask:1,reply:1},{requestMask:3,reply:1},{requestMask:3,reply:2},{requestMask:2,reply:2}];
 const initial={clients:1,servers:1,readyClients:0,readyServers:0};
 const target=s=>s.clients===4&&s.servers===8;
 const compatible=(s,checkReply=true)=>clients.every((c,i)=>!(s.clients&(1<<i))||servers.every((v,j)=>!(s.servers&(1<<j))||((c.request&v.requestMask)===c.request&&(!checkReply||(v.reply&c.replyMask)===v.reply))));
 function edges(s,mutation){
   const out=[];
   for(const [key,ready,n] of [["clients","readyClients",clients.length],["servers","readyServers",servers.length]])for(let i=0;i<n;i++){
     const b=1<<i;
     if(!(s[key]&b)&&!(s[ready]&b))out.push([`prepare_${key}_${i}`,{...s,[ready]:s[ready]|b}]);
     if((s[ready]&b)&&!(s[key]&b)){
       const t={...s,[key]:s[key]|b,[ready]:s[ready]&~b};
       if(compatible(t,mutation!=="request_only"))out.push([`publish_${key}_${i}`,t]);
     }
     if((s[key]&b)&&(s[key]&~b))out.push([`drain_${key}_${i}`,{...s,[key]:s[key]&~b}]);
     if(s[ready]&b)out.push([`abort_${key}_${i}`,{...s,[ready]:s[ready]&~b}]);
   }
   return out;
 }
 function explore(mutation){
  const q=[[initial,[]]],seen=new Set([JSON.stringify(initial)]);let transitions=0,witness=null;
  for(let i=0;i<q.length;i++){
   const [s,trace]=q[i];if(target(s)&&witness===null)witness=trace;
   for(const [a,t] of edges(s,mutation)){
    transitions++;
    if(!t.clients||!t.servers||!compatible(t))return {states:seen.size,transitions,violation:"live request/reply schema mismatch",trace:[...trace,a]};
    const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push([t,[...trace,a]])}
   }
  }
  return {states:seen.size,transitions,violation:null,upgradeWitness:witness};
 }
 const correct=explore(null), mutant=explore("request_only");
 if(correct.violation||!correct.upgradeWitness||!mutant.violation)throw Error("model or negative control failed");
 return {clientVersions:clients.length,serverVersions:servers.length,correct,mutant};
}
console.log(JSON.stringify(verifyBidirectionalCompatibility(),null,2));

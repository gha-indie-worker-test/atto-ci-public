// Abstract finite publication protocol; not SQLite implementation execution.
function model(){
 const states=[{g:0,m:-1,row:null}]; const seen=new Set();let checks=0,rejections=0,visible=0,mutant=0;
 for(let pos=0;pos<states.length;pos++){
  const s=states[pos],key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
  for(const op of ["refresh","manifest","publish0","publish1","stalePublish","query"]){
   let n=JSON.parse(key),accepted=false;
   if(op==="refresh"&&s.g<2){n.g++;accepted=true;}
   if(op==="manifest"){n.m=s.g;accepted=true;}
   if(op.startsWith("publish")){
    const d=Number(op.slice(-1));if(s.m===s.g&&(!s.row||s.row.g<s.g||(s.row.g===s.g&&s.row.d===d))){n.row={g:s.g,d};accepted=true;}
   }
   if(op==="query"){
    accepted=s.m===s.g&&s.row!==null&&s.row.g===s.g;
    if(accepted)visible++;
    if(s.row&&!accepted)mutant++;
   }
   if(!accepted){rejections++;if(JSON.stringify(n)!==key)throw Error("failure not atomic");}
   if(op==="query"&&accepted&&(s.row.g!==s.g||s.m!==s.g))throw Error("stale read");
   if(op.startsWith("publish")&&s.row&&s.row.g===s.g&&accepted&&n.row.d!==s.row.d)throw Error("divergence");
   if(op==="stalePublish"&&accepted)throw Error("stale write");
   checks++;
   if(!seen.has(JSON.stringify(n)))states.push(n);
  }
 }
 return {states:seen.size,checks,rejections,visible,mutant};
}
const result=model();
if(JSON.stringify(result)!=="{\"states\":29,\"checks\":174,\"rejections\":102,\"visible\":6,\"mutant\":14}")throw Error("inventory mismatch");
console.log(JSON.stringify(result));

// Bounded abstract signature admission model; not production compiler or metadata parser proof.
// Each candidate has one abstract argument type and return type. Duplicate identities fail closed.
function verify(){
 const types=["i32","i64","f64"];
 const methods=[];
 for(const arg of types)for(const result of types)methods.push({arg,result});
 let domains=0,admissions=0,rejections=0;
 // Finite abstract model: exact signature plus artifact and authority; no widening.
 for(let mask=0;mask<(1<<methods.length);mask++){
  const available=methods.filter((_,i)=>mask&(1<<i));
  for(const arg of types)for(const result of types)for(const pin of [false,true])for(const grant of [false,true])for(const duplicate of [false,true]){
   let entries=available.map(x=>({...x}));
   if(duplicate)entries.push({arg,result});
   const exact=entries.filter(x=>x.arg===arg&&x.result===result);
   const expected=pin&&grant&&exact.length===1;
   let found=null,count=0;
   if(pin&&grant)for(const x of entries)if(x.arg===arg&&x.result===result){found=x;count++;}
   const accepted=found!==null&&count===1;
   if(accepted!==expected)throw Error("model mismatch");
   if(accepted)admissions++;else rejections++;domains++;
  }
 }
 const fixture=[{arg:"i32",result:"i64"},{arg:"i64",result:"i32"},{arg:"i64",result:"i64"}];
 function resolve(entries,arg,result,pin,grant,mutant){
  if((!pin&&mutant!=="ignore-pin")||(!grant&&mutant!=="ignore-grant"))return false;
  const c=entries.filter(x=>(x.arg===arg||mutant==="ignore-argument")&&(x.result===result||mutant==="ignore-result"));
  return mutant==="first-match"?c.length>0:c.length===1;
 }
 const cases=[
  ["ignore-pin",fixture,"i64","i64",false,true],
  ["ignore-grant",fixture,"i64","i64",true,false],
  ["ignore-argument",[fixture[0]],"i64","i64",true,true],
  ["ignore-result",[fixture[1]],"i64","i64",true,true],
  ["first-match",[fixture[2],fixture[2]],"i64","i64",true,true]
 ];
 for(const [m,entries,arg,result,pin,grant] of cases)if(resolve(entries,arg,result,pin,grant,"")||!resolve(entries,arg,result,pin,grant,m))throw Error("mutation control "+m);
 return {domains,admissions,rejections,mutants:cases.length};
}
console.log(JSON.stringify(verify()));

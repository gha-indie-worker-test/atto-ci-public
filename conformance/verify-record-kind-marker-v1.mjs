// HOST_ONLY abstract Record marker and logical presence reference.
function verify(){
 const unit=Object.freeze({type:"Unit"}),none=Object.freeze({type:"Option<int>",tag:"None"}),someNone=Object.freeze({type:"Option<Option<int>>",tag:"Some",payload:none});
 const env=new Map([["u",unit],["missing",none],["nested",someNone],["x",Object.freeze({type:"int",value:42})]]);
 function build(style,items,mutant=""){
  if(!["paren","brace"].includes(style))throw Error("marker style");
  const fields=new Map();
  if(mutant==="marker-slot")fields.set(":",unit);
  for(const item of items){
   if(item.kind==="capture"&&!env.has(item.key))throw Error("E_RECORD_CAPTURE");
   if(item.kind!=="capture"&&item.kind!=="field")throw Error("E_RECORD_FIELD");
   if(fields.has(item.key))throw Error("E_DUPLICATE_FIELD");
   const value=item.kind==="capture"?env.get(item.key):item.value;
   if(mutant==="drop-none"&&value.tag==="None")continue;
   fields.set(item.key,value);
  }
  return fields;
 }
 function check(x,msg){if(!x)throw Error(msg);}
 let accepted=0,rejected=0,shapeChecks=0;
 const keys=[...env.keys()];
 for(const style of ["paren","brace"]){
  for(let n=0;n<=keys.length;n++){
   const total=keys.length**n;
   for(let code=0;code<total;code++){
    let q=code;const names=[];
    for(let i=0;i<n;i++){names.push(keys[q%keys.length]);q=Math.floor(q/keys.length);}
    for(let mask=0;mask<2**n;mask++){
     const items=names.map((key,i)=>mask&(1<<i)?{kind:"field",key,value:env.get(key)}:{kind:"capture",key});
     if(new Set(names).size!==n){
      try{build(style,items);throw Error("accepted duplicate");}catch(e){check(e.message==="E_DUPLICATE_FIELD","wrong rejection");rejected++;}
     }else{
      const f=build(style,items);check(f.size===n,"marker or absence changed arity");check([...f.keys()].join(",")===names.join(","),"order");
      for(const k of names){check(f.get(k)===env.get(k),"whole value");shapeChecks++;}
      accepted++;
     }
    }
   }
  }
  try{build(style,[{kind:"capture",key:"None"}]);throw Error("accepted builtin");}catch(e){check(e.message==="E_RECORD_CAPTURE","builtin not lexical");rejected++;}
 }
 check(build("paren",[]).size===0,"empty");
 check(build("brace",[{kind:"field",key:"v",value:none}]).size===1,"None presence");
 check(build("paren",[{kind:"field",key:"v",value:unit}]).size===1,"Unit presence");
 check(someNone.payload===none&&someNone!==none,"nested option identity");
 check(build("paren",[],"marker-slot").size!==0,"marker mutant");
 check(build("paren",[{kind:"capture",key:"missing"}],"drop-none").size!==1,"None mutant");
 return {accepted,rejected,shapeChecks,mutationsDetected:2};
}
console.log(JSON.stringify(verify()));

// Bounded already-lexed entry classification and scalar/reference value controls; not a production compiler.
function verify(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 // Bounded abstract syntax: tokens are already lexed; no production grammar claim.
 const kinds=["pun","field","raw-field","arrow","spread-record","spread-map","scalar","pair","invalid"];
 function classify(delim,items,expected="none"){
  if(delim==="group-colon")return items.length===1&&items[0]==="pun"?"read":"reject";
  if(delim==="normalized"){
   return items.every(x=>["pun","field","spread-record"].includes(x))?"normalized-record":"reject";
  }
  if(delim==="dot-brace")return items.every(x=>["pun","field","raw-field","spread-record"].includes(x))?"exact-record":"reject";
  if(delim!=="brace")return "reject";
  if(!items.length)return expected==="record"?"exact-record":expected==="map"?"map":"reject";
  if(items.every(x=>["pun","field","spread-record"].includes(x)))return "exact-record";
  if(items.every(x=>x==="arrow"||x==="spread-map")&&items.includes("arrow"))return "map";
  return "reject";
 }
 let classified=0;
 for(const d of ["brace","dot-brace","normalized","group-colon"])
 for(const expected of ["none","record","map"])
 for(let len=0;len<=3;len++){
  for(let i=0;i<kinds.length**len;i++){
   let j=i,items=[];for(let k=0;k<len;k++){items.push(kinds[j%kinds.length]);j=Math.floor(j/kinds.length);}
   const result=classify(d,items,expected);classified++;
   if(items.length)assert(result===classify(d,items,"none"),"expected type reclassification");
   if(result.includes("record"))assert(!items.includes("arrow")&&!items.includes("spread-map"),"map leaked into record");
   if(result==="map")assert(!items.some(x=>["pun","field","raw-field"].includes(x)),"record leaked into map");
   if(result==="read")assert(d==="group-colon"&&items.length===1,"grouping");
  }
 }
 const examples=[
 ["brace",["pun"],"none","exact-record"],["brace",["pun","pun"],"none","exact-record"],
 ["brace",["field","pun"],"none","exact-record"],["brace",["arrow","pun"],"map","reject"],
 ["dot-brace",[],"none","exact-record"],["brace",[],"record","exact-record"],
 ["brace",[],"none","reject"],["brace",[],"map","map"],["normalized",[],"none","normalized-record"],
 ["normalized",["pun"],"none","normalized-record"],["normalized",["raw-field"],"none","reject"],
 ["group-colon",["pun"],"none","read"],["group-colon",["pun","pun"],"none","reject"],
 ["dot-brace",["raw-field"],"none","exact-record"],["brace",["raw-field"],"none","reject"],
 ["dot-brace",["arrow"],"none","reject"],["normalized",["spread-map"],"none","reject"],
 ["dot-brace",["spread-map"],"none","reject"],["brace",["arrow","spread-map"],"none","map"]
 ];
 for(const [d,i,e,w] of examples)assert(classify(d,i,e)===w,"example "+d+i);
 // ASCII subset only; exact label uses code point identity, no normalization.
 const identifier=x=>/^[A-Za-z_][A-Za-z_0-9]*$/.test(x)&&!["_","const","let","end"].includes(x);
 const exact=x=>typeof x==="string"&&x.length>0&&!/[\u0000-\u001f\u007f-\u009f]/.test(x)&&!Array.from(x).some(c=>c.length===1&&c.charCodeAt(0)>=0xd800&&c.charCodeAt(0)<=0xdfff);
 function construct(domain,items,env,trace){
  const labels=new Set();
  // Static shape/ownership checks before reading any field.
  for(const i of items){
   if(!(domain==="normalized"?identifier(i.key):exact(i.key))||labels.has(i.key))throw Error("label");
   labels.add(i.key);
   if(i.pun&&(!identifier(i.key)||!Object.hasOwn(env,i.key)||env[i.key].moved||!env[i.key].readable))throw Error("binding");
  }
  const values=Object.create(null);
  for(const i of items){trace.push(i.key);values[i.key]=i.pun?env[i.key].value:i.value;}
  return values;
 }
 const env={v:{value:{x:5},readable:true},r:{value:42,readable:true}};
 const trace=[];const one=construct("exact",[{key:"v",pun:true}],env,trace);
 assert(JSON.stringify(one)==='{"v":{"x":5}}',"capture value");
 const nested=construct("exact",[{key:"v",value:one}],env,[]);
 assert(JSON.stringify(nested)==='{"v":{"v":{"x":5}}}',"nested capture");
 const two=construct("normalized",[{key:"r",pun:true},{key:"v",pun:true}],env,trace);
 assert(two.r===42&&trace.join(",")==="v,r,v","source order");
 const raw=construct("exact",[{key:"x-y",value:1},{key:"é",value:2},{key:"e\u0301",value:3},{key:"__proto__",value:4}],env,[]);
 assert(Object.keys(raw).length===4&&raw.__proto__===4,"exact keys");
 const bad=[
 ["normalized",[{key:"x-y",value:1}],env],["exact",[{key:"v",pun:true},{key:"v",value:2}],env],
 ["exact",[{key:"absent",pun:true}],env],["exact",[{key:"v",pun:true}],{v:{...env.v,moved:true}}],
 ["exact",[{key:"v",pun:true}],{v:{...env.v,readable:false}}],
 ["exact",[{key:"\0",value:1}],env],["exact",[{key:"",value:1}],env],
 ["exact",[{key:"\ud800",value:1}],env],["normalized",[{key:"end",value:1}],env]
 ];
 for(const [d,i,e] of bad){const t=[];let rejected=false;try{construct(d,i,e,t)}catch{rejected=true;}assert(rejected&&t.length===0,"preflight");}
 return {classificationCases:classified,explicitExamples:examples.length,valueControls:4,rejectionControls:bad.length};
}
console.log(JSON.stringify(verify()));

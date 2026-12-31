// HOST_ONLY reference model. Abstract values and ASCII keys, not parser or compiler.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const R=(fields)=>({kind:"Record",fields:Object.fromEntries(Object.entries(fields).sort(([a],[b])=>a<b?-1:a>b?1:0))});
 const T=(...slots)=>({kind:"Tuple",slots});
 const U={kind:"Unit"}, I={kind:"int"}, S={kind:"string"}, M={kind:"Map",args:[S,{kind:"any"}]};
 const O=t=>({kind:"Option",args:[t]}), E=(t,e)=>({kind:"Result",args:[t,e]});
 const P=t=>({kind:"Pair",args:[t]});
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const val=(type,tag,payload)=>({type,tag,payload});
 const empty=[R({}),T(),U,M,T(U),T(I),R({name:S}),P(I)];
 const values=empty.map((type,i)=>val(type,"value",i));
 function record(style,items,env){
  const fields=new Map();for(const item of items){
   const k=item.key;
   if(item.role==="capture"&&(!/^[A-Za-z_][A-Za-z_0-9]*$/.test(k)||!env.has(k)))throw Error("capture");
   if(style==="paren"&&!/^[A-Za-z_][A-Za-z_0-9]*$/.test(k))throw Error("domain");
   if(fields.has(k))throw Error("duplicate");
   fields.set(k,item.role==="capture"?env.get(k):item.value);
  }
  return {type:R(Object.fromEntries([...fields].map(([k,v])=>[k,v.type]))),fields};
 }
 const styles=["brace","paren","dot","bar"], roles=["capture","quoted-capture","explicit"];
 let distinct=0,captures=0,adt=0,inference=0,rejections=0;
 for(let i=0;i<empty.length;i++)for(let j=0;j<empty.length;j++){
  assert(same(empty[i],empty[j])===(i===j),"kind/shape erasure");distinct++;
 }
 for(const v of values){
  const env=new Map([["p",v]]);
  for(const a of styles)for(const b of styles)for(const x of roles)for(const y of roles){
   const item=role=>({key:"p",role:role==="explicit"?"field":"capture",value:v});
   const l=record(a,[item(x)],env),r=record(b,[item(y)],env);
   assert(same(l.type,r.type)&&l.fields.get("p")===v&&r.fields.get("p")===v,"capture changed payload");captures++;
  }
  for(const style of styles){
   for(const items of [[{role:"capture",key:"missing"}],[{role:"field",key:"p",value:v},{role:"capture",key:"p"}]]){
    let denied=false;try{record(style,items,env)}catch(e){denied=["capture","duplicate"].includes(e.message)}assert(denied,"invalid capture accepted");rejections++;
   }
  }
  const none=val(O(v.type),"None"),some=val(O(v.type),"Some",v);
  const nested=val(O(O(v.type)),"Some",none),outerNone=val(O(O(v.type)),"None");
  const ok=val(E(v.type,S),"Ok",v),err=val(E(S,v.type),"Err",v);
  const checks=[!same(none,some),!same(nested,outerNone),nested.payload===none,some.payload===v,ok.payload===v,err.payload===v,!same(ok.type,err.type)||!same(ok,err),!same(O(v.type),E(v.type,S)),same(T(v.type,U).slots[0],v.type),same(R({p:v.type}).fields.p,v.type)];
  for(const c of checks){assert(c,"ADT identity");adt++}
  for(const candidate of empty){assert(same(v.type,candidate)===(v.type===candidate),"closed inference reuse");inference++}
 }
 return {distinct,captures,adt,inference,rejections,scope:"HOST_ONLY abstract type/capture/tag model; no lexer or compiler"};
}
console.log(JSON.stringify(verify()));

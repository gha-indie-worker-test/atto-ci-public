// Abstract static slot model. Tuple payload is one argument; no backend invoked.
function verify(){
 const values=[{kind:"int",value:5},{kind:"tuple",types:["int","int","int"],value:[1,2,3]},{kind:"tuple",types:["int","int"],value:[1,2]},{kind:"tuple",types:["int","bool","int"],value:[1,true,3]},{kind:"record",value:{x:1,y:2,z:3}},{kind:"tuple",types:[],value:[]}];
 const labels=[null,"v","g","unknown"],items=labels.flatMap(label=>values.map(value=>({label,value})));
 const isTuple=v=>v.kind==="tuple"&&v.types.length===3&&v.types.every(t=>t==="int");
 function plan(xs){
   const slots=[null,null],order=[];let named=false,next=0;
   for(let i=0;i<xs.length;i++){
    const x=xs[i];let k;
    if(x.label===null){if(named)return null;k=next++;}
    else{named=true;k=["v","g"].indexOf(x.label);}
    if(k<0||k>=2||slots[k]!==null)return null;
    if(k===0?x.value.kind!=="int":!isTuple(x.value))return null;
    slots[k]=i;order.push(i);
   }
   if(slots.includes(null))return null;
   return {slots,order};
 }
 let checked=0,admitted=0;
 for(const a of items)for(const b of items){
  const xs=[a,b],r=plan(xs);
  const forward=a.value.kind==="int"&&isTuple(b.value)&&(a.label===null||a.label==="v")&&(b.label==="g"||(a.label===null&&b.label===null));
  const reverse=isTuple(a.value)&&b.value.kind==="int"&&a.label==="g"&&b.label==="v";
  if(Boolean(r)!==(forward||reverse))throw Error("slot plan disagrees with independent oracle");
  if(r){admitted++;if(r.order.join()!=="0,1"||r.slots.join()!==(forward?"0,1":"1,0"))throw Error("slot ordering");}
  checked++;
 }
 for(const a of items)if(plan([a])!==null)throw Error("missing formal accepted");
 for(const a of items)for(const b of items)for(const c of items){if(plan([a,b,c])!==null)throw Error("extra formal accepted");checked++;}
 return {checked,admitted,scope:"ABSTRACT_SLOT_MODEL_NOT_COMPILER_GUEST"};
}
console.log(JSON.stringify(verify(),null,2));

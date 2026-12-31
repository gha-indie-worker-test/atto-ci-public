import { verifyScalarContracts } from "../reference/schema-field-contract-v1.mjs";

function exerciseContracts(verifyScalarContracts){
  const field=(required=true,nullable=false,type="i64")=>({id:"age",name:"age",type,required,nullable});
  const schema=fields=>({schema:"atto.schema-ir.scalar.v1",profile:"data",objects:[{id:"user",name:"user",kind:"record",fields}]});
  const req=(required=true,nullable=false,range=null,type="i64")=>({name:"age",required,nullable,type,range});
  const c=(fields,name="age_contract")=>({name,fields});
  const range=(min,max)=>({min:String(min),max:String(max)});
  const refine=(min,max)=>[{field:"age",...range(min,max)}];
  const check=(s,r,cs,names=["age_contract"])=>verifyScalarContracts(s,r,names,cs);
  let checks=0;const ok=v=>{if(!v)throw Error("check "+checks);checks++};
  const reject=f=>{let bad=false;try{f()}catch{bad=true}ok(bad)};
  ok(check(schema([field()]),refine(0,10),[c([req(true,false,range(-1,20))])]).admitted);
  ok(!check(schema([field()]),[],[c([req(true,false,range(0,10))])]).admitted);
  ok(check(schema([]),[],[c([req(false)])]).admitted);
  ok(!check(schema([]),[],[c([req()])]).admitted);
  ok(!check(schema([field(false)]),[],[c([req()])]).admitted);
  ok(!check(schema([field(true,true)]),[],[c([req()])]).admitted);
  ok(!check(schema([field(true,false,"string")]),[],[c([req()])]).admitted);
  ok(check(schema([field(),{id:"extra",name:"extra",type:"bool",required:true,nullable:false}]),[],[c([req()])]).admitted);
  ok(check(schema([field()]),[],[],["age_contract"]).results[0].status==="unknown");
  ok(!check(schema([field()]),[],[c([req()])],["age_contract","other"]).admitted);
  ok(check(schema([field()]),[],[c([req()]),c([req(false,true)],"other")],["other","age_contract"]).admitted);
  ok(!check(schema([field()]),[],[c([req()]),c([req(true,false,range(0,0))],"other")],["other","age_contract"]).admitted);
  for(const r of [refine(1,0),refine("-0",1),refine("01",1),refine("9223372036854775808","9223372036854775808"),refine("-9223372036854775809",1),[{field:"missing",min:"0",max:"1"}],[...refine(0,1),...refine(0,1)]])reject(()=>check(schema([field()]),r,[c([req()])]));
  reject(()=>check(schema([field(true,false,"bool")]),refine(0,1),[c([req()])]));
  reject(()=>check(schema([field()]),[],[c([req(),req()])]));
  reject(()=>check(schema([field()]),[],[c([req()]),c([req()])]));
  reject(()=>check(schema([field()]),[],[c([req(false,true,range(0,1),"bool")])]));
  reject(()=>check(schema([field()]),[],[c([req()])],["age_contract","age_contract"]));
  ok(check(schema([field()]),refine("-9223372036854775808","9223372036854775807"),[c([req(true,false,range("-9223372036854775808","9223372036854775807"))])]).admitted);
  const bounds=[];for(let a=-2;a<=2;a++)for(let b=a;b<=2;b++)bounds.push([a,b]);
  const profiles=[null,...bounds.flatMap(([a,b])=>[false,true].flatMap(required=>[false,true].map(nullable=>({a,b,required,nullable}))))];
  const domain=[undefined,null,-3,-2,-1,0,1,2,3];
  const accepts=(p,v,open)=>p===null?(open||v===undefined):v===undefined?!p.required:v===null?p.nullable:typeof v==="number"&&v>=p.a&&v<=p.b;
  let pairs=0,comparisons=0;
  for(const w of profiles)for(const r of profiles){
    const s=schema(w?[field(w.required,w.nullable)]:[]);
    const refinements=w?refine(w.a,w.b):[];
    const cs=[c(r?[req(r.required,r.nullable,range(r.a,r.b))]:[])];
    const oracle=domain.every(v=>{comparisons++;return !accepts(w,v,false)||accepts(r,v,true)});
    if(check(s,refinements,cs).admitted!==oracle)throw Error("interval oracle mismatch");
    pairs++;
  }
  return {checks,pairs,comparisons,profiles:profiles.length};
}
console.log(exerciseContracts(verifyScalarContracts));

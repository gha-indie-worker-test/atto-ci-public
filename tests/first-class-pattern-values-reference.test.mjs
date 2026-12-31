// Host reference only; not compiler or guest evidence.
function model(){
 const values=[{tag:"int",v:5},{tag:"int",v:0},{tag:"int",v:-1},{tag:"string",v:"5"},{tag:"bool",v:true},{tag:"float",v:5}];
 const patterns=[{kind:"on",v:values[0]},{kind:"on",v:values[1]},{kind:"on",v:values[3]},{kind:"is",tag:"int"},{kind:"is",tag:"string"},{kind:"is",tag:"bool"},{kind:"is",tag:"float"}];
 const matrix=[[1,0,0,0,0,0],[0,1,0,0,0,0],[0,0,0,1,0,0],[1,1,1,0,0,0],[0,0,0,1,0,0],[0,0,0,0,1,0],[0,0,0,0,0,1]];
 // Restricted nominal tagged scalar model. Numeric cross-type equality is deliberately
 // outside this slice: only on literals with an explicitly fixed comparison domain.
 const eq=(p,x)=>p.kind==="on"?p.v.tag===x.tag&&p.v.v===x.v:p.kind==="is"?p.tag===x.tag:false;
 const check=(ok,why)=>{if(!ok)throw Error(why)};
 const lists=[[]]; for(let n=1;n<=3;n++){const prev=lists.filter(a=>a.length===n-1);for(const a of prev)for(let i=0;i<patterns.length;i++)lists.push([...a,i]);}
 function select(input, ids, accept=eq){let count=0;const v=input();for(const i of ids){count++;if(accept(patterns[i],v))return {i,count};}return {i:-1,count};}
 let cases=0;for(let j=0;j<values.length;j++)for(const ids of lists){
  const k=ids.findIndex(i=>matrix[i][j]===1);let reads=0;
  const actual=select(()=>{reads++;return values[j]},ids);
  check(reads===1,"subject");check(actual.i===(k<0?-1:ids[k]),"priority");check(actual.count===(k<0?ids.length:k+1),"short circuit");cases++;
 }
 let mutants=0;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(!same(select(()=>values[0],[0,3]),select(()=>values[0],[3,0])))mutants++;
 if(!same(select(()=>values[3],[3]),select(()=>values[3],[3],(p,x)=>p.kind==="is"?true:eq(p,x))))mutants++;
 if(!same(select(()=>values[0],[0,3]),{i:0,count:2}))mutants++;
 if(!same(select(()=>values[3],[0]),select(()=>values[3],[0],(p,x)=>p.kind==="on"?String(p.v.v)===String(x.v):eq(p,x))))mutants++;
 check(mutants===4,"counterexample controls");
 return {lists:lists.length,values:values.length,cases,mutants};
}
console.log(JSON.stringify(model()));

// Direct-arm host model; not Atto parser, checker or guest evidence.
function directPatternModel(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const subjects=[
 {family:"scalar",tag:"string",value:"hi"},
 {family:"scalar",tag:"string",value:"foo"},
 {family:"scalar",tag:"int",value:7},
 {family:"object",tag:"Thing",interfaces:["Foo"]},
 {family:"object",tag:"Foo",interfaces:[]},
 {family:"Option",tag:"Some",payload:7},
 {family:"Option",tag:"None"},
 {family:"Other",tag:"Some",payload:7},
 {family:"Other",tag:"None"},
 {family:"Option",tag:"Some",payload:8}
 ];
 const patterns=[
 {kind:"on",tag:"string",value:"hi"},{kind:"on",tag:"string",value:"foo"},
 {kind:"is",tag:"int"},{kind:"implements",name:"Foo"},
 {kind:"variant",family:"Option",tag:"Some"},{kind:"variant",family:"Option",tag:"None"},
 {kind:"variant",family:"Option",tag:"Some",payload:{kind:"on",tag:"int",value:7}},
 {kind:"wildcard"}
 ];
 const expected=[
 [1,0,0,0,0,0,0,0,0,0],
 [0,1,0,0,0,0,0,0,0,0],
 [0,0,1,0,0,0,0,0,0,0],
 [0,0,0,1,0,0,0,0,0,0],
 [0,0,0,0,0,1,0,0,0,1],
 [0,0,0,0,0,0,1,0,0,0],
 [0,0,0,0,0,1,0,0,0,0],
 [1,1,1,1,1,1,1,1,1,1]
 ];
 function apply(p,x,trace){
 switch(p.kind){
 case "on":return x.tag===p.tag&&x.family==="scalar"&&x.value===p.value;
 case "is":return x.tag===p.tag;
 case "implements":return (x.interfaces??[]).includes(p.name);
 case "variant":
 if(x.family!==p.family||x.tag!==p.tag)return false;
 if(!p.payload)return true;
 trace.projections++;
 return apply(p.payload,{family:"scalar",tag:"int",value:x.payload},trace);
 case "wildcard":return true;
 default:throw Error("invalid descriptor");
 }
 }
 function dispatch(input,arms){
 const trace={reads:0,indices:[],guards:[],projections:0,selected:[]};
 trace.reads++;const x=input();
 for(let k=0;k<arms.length;k++){
 const a=arms[k];trace.indices.push(k);
 const p=a.get();
 if(!apply(p,x,trace))continue;
 trace.guards.push(k);
 if(!a.guard())continue;
 trace.selected.push(k);return {k,trace};
 }
 return {k:-1,trace};
 }
 let cases=0;const sequences=[[]];
 for(let n=1;n<=3;n++){for(const a of sequences.filter(a=>a.length===n-1))for(let i=0;i<patterns.length;i++)sequences.push([...a,i]);}
 for(let j=0;j<subjects.length;j++)for(const ids of sequences)for(const gate of [false,true]){
 const calls=[];const arms=ids.map((i,k)=>({get:()=>{calls.push(k);return patterns[i]},guard:()=>gate||k%2===1}));
 const k=ids.findIndex((i,k)=>expected[i][j]&&(gate||k%2===1));
 const reached=k<0?ids.length:k+1;
 const expectedGuards=ids.slice(0,reached).map((i,k)=>expected[i][j]?k:-1).filter(i=>i>=0);
 const projections=ids.slice(0,reached).filter(i=>i===6&&(j===5||j===9)).length;
 let reads=0;const result=dispatch(()=>{reads++;return subjects[j]},arms);
 assert(result.k===k&&reads===1&&result.trace.reads===1,"selection/subject");
 assert(JSON.stringify(calls)===JSON.stringify(Array.from({length:reached},(_,i)=>i)),"reached index once");
 assert(JSON.stringify(result.trace.guards)===JSON.stringify(expectedGuards),"guard after match");
 assert(result.trace.projections===projections,"tag before projection; discard no projection");
 assert(result.trace.selected.length===(k<0?0:1),"one selected arm");
 cases++;
 }
 let skipped=0;const poison=()=>{throw Error("index failure")};
 assert(dispatch(()=>subjects[0],[{get:()=>patterns[0],guard:()=>true},{get:poison,guard:()=>true}]).k===0,"later index skipped");
 try{dispatch(()=>subjects[1],[{get:poison,guard:()=>true},{get:()=>{skipped++;return patterns[7]},guard:()=>true}]);throw Error("swallowed failure")}catch(e){assert(e.message==="index failure"&&skipped===0,"failure is not nonmatch")}
 const mutants=[
 subjects[7].tag===patterns[4].tag&&!expected[4][7],
 subjects[4].tag===patterns[3].name&&!expected[3][4],
 subjects[9].tag===patterns[6].tag&&!expected[6][9],
 expected[4][5]===1&&patterns[4].payload===undefined
 ];
 assert(mutants.every(Boolean),"negative controls");
 return {cases,sequences:sequences.length,subjects:subjects.length,guards:2,negativeControls:mutants.length,errorControls:2};
}
console.log(JSON.stringify(directPatternModel()));

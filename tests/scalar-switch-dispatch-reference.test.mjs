// Finite host reference only; not Atto compiler or guest evidence.
function run(){
 const groups=[[0],[1],[7,8],[-1,5]];
 const kinds=groups.map(values=>({kind:"labels",values})).concat([{kind:"predicate",id:0},{kind:"predicate",id:1}]);
 const subjects=[-(1n<<63n),-1n,0n,1n,4n,5n,6n,7n,8n,(1n<<63n)-1n];
 const pred=(id,v)=>id===0?v<5n:v>=7n;
 const check=(x,m)=>{if(!x)throw Error(m)};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function reference(input,arms){const v=input(),trace=[];for(let i=0;i<arms.length;i++){const a=arms[i];if(a.kind==="predicate"){trace.push(a.id);if(pred(a.id,v))return {i,trace};}else if(a.values.some(x=>BigInt(x)===v))return {i,trace};}return {i:arms.length,trace};}
 function compile(arms){let plan=[];for(let i=0;i<arms.length;){if(arms[i].kind==="predicate"){plan.push({kind:"predicate",id:arms[i].id,index:i++});continue;}const table=new Map();while(i<arms.length&&arms[i].kind==="labels"){for(const n of arms[i].values){const k=BigInt(n);if(!table.has(k))table.set(k,i);}i++;}plan.push({kind:"table",table});}return plan;}
 function lowered(input,arms,plan=compile(arms)){const v=input(),trace=[];for(const a of plan){if(a.kind==="table"){if(a.table.has(v))return {i:a.table.get(v),trace};}else{trace.push(a.id);if(pred(a.id,v))return {i:a.index,trace};}}return {i:arms.length,trace};}
 const lists=[[]];for(let n=1;n<=4;n++)for(const a of lists.filter(a=>a.length===n-1))for(const k of kinds)lists.push([...a,k]);
 let cases=0;for(const a of lists){const plan=compile(a);for(const v of subjects){let reads=0;const got=lowered(()=>{reads++;return v},a,plan);check(reads===1,"once");check(same(got,reference(()=>v,a)),"refinement");cases++;}}
 const a=[kinds[4],kinds[0]], v=0n;
 const b=[kinds[2],kinds[5]], w=7n;
 const c=[kinds[1],kinds[0]], z=0n;
 const controls=[!same(reference(()=>v,a),lowered(()=>v,a,[{kind:"table",table:new Map([[0n,1]])},{kind:"predicate",id:0,index:0}])),!same(reference(()=>w,b),{i:0,trace:[1]}),!same(reference(()=>z,c),{i:2,trace:[]}),!same(reference(()=>8n,[kinds[2]]),{i:1,trace:[]})];
 check(controls.every(Boolean),"fault controls");
 return {plans:lists.length,subjects:subjects.length,cases,controls:controls.length};
}
console.log(JSON.stringify(run()));

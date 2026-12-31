// Source-free bounded oracle; not parser/guest/AOT evidence.
import test from 'node:test';
function verifyStructConstructionV2(){
 const counts={overload:0,named:0,initialization:0,delegation:0,negativeControls:0};
 function check(group,condition,detail){if(!condition)throw new Error(group+": "+detail);counts[group]++;}
 const types=["int","bool","pkg::A","pkg::B"];
 const vectors=[[],...types.map(t=>[t]),...types.flatMap(a=>types.map(b=>[a,b]))];
 const key=a=>JSON.stringify(a);
 function select(family,args){const keys=family.map(key);if(new Set(keys).size!==keys.length)return "DUPLICATE";const matches=family.filter(f=>f.length===args.length&&f.every((t,i)=>t===args[i]));return matches.length===1?key(matches[0]):"NO_MATCH";}
 for(const a of vectors)for(const b of vectors)for(const x of vectors){const expected=key(a)===key(b)?"DUPLICATE":key(x)===key(a)?key(a):key(x)===key(b)?key(b):"NO_MATCH";check("overload",select([a,b],x)===expected,JSON.stringify([a,b,x]));check("overload",select([b,a],x)===expected,"declaration order");}
 function bind(labels,args){let slots=Array(labels.length).fill(null),order=[];for(const [label,value] of args){const i=labels.indexOf(label);if(i<0||slots[i]!==null)return null;slots[i]=value;order.push(value);}return slots.includes(null)?null:{slots,order};}
 for(const a of ["x","y","z","unknown"])for(const b of ["x","y","z","unknown"])for(const c of ["x","y","z","unknown"]){const supplied=[a,b,c];const args=supplied.map((l,i)=>[l,i]);const actual=bind(["x","y","z"],args);const ok=supplied.slice().sort().join("")==="xyz";check("named",ok?JSON.stringify(actual)===JSON.stringify({slots:["x","y","z"].map(l=>supplied.indexOf(l)),order:[0,1,2]}):actual===null,supplied.join(","));}
 function run(trace){let done=[],published=false;for(const op of trace){if(op==="fail")return {status:"FAIL",drop:done.slice().reverse(),published:false};if(op==="escape")return {status:"REJECT"};if(op==="readX"&&!done.includes("x")||op==="readY"&&!done.includes("y"))return {status:"REJECT"};if(op==="x"||op==="y"){if(done.includes(op))return {status:"REJECT"};done.push(op);}}if(done.length===2)published=true;return published?{status:"OK",drop:[],published:true}:{status:"REJECT"};}
 function oracle(trace){const f=trace.indexOf("fail"),prefix=f<0?trace:trace.slice(0,f);const xs=prefix.filter(x=>x==="x"),ys=prefix.filter(x=>x==="y");const invalid=prefix.includes("escape")||xs.length>1||ys.length>1||prefix.some((x,i)=>(x==="readX"&&!prefix.slice(0,i).includes("x"))||(x==="readY"&&!prefix.slice(0,i).includes("y")));if(invalid)return {status:"REJECT"};if(f>=0)return {status:"FAIL",drop:prefix.filter(x=>x==="x"||x==="y").reverse(),published:false};return xs.length===1&&ys.length===1?{status:"OK",drop:[],published:true}:{status:"REJECT"};}
 const ops=["x","y","readX","readY","escape","fail"];function visit(trace,remaining){check("initialization",JSON.stringify(run(trace))===JSON.stringify(oracle(trace)),trace.join(","));if(remaining)for(const op of ops)visit([...trace,op],remaining-1);}visit([],6);
 function acyclic(edges){const active=new Set(),done=new Set();function walk(n){if(n===-1||done.has(n))return true;if(active.has(n))return false;active.add(n);if(!walk(edges[n]))return false;active.delete(n);done.add(n);return true;}return edges.every((_,i)=>walk(i));}
 for(let a=-1;a<4;a++)for(let b=-1;b<4;b++)for(let c=-1;c<4;c++)for(let d=-1;d<4;d++){const e=[a,b,c,d];const expected=e.every((_,i)=>{let n=i;for(let j=0;j<4&&n!==-1;j++)n=e[n];return n===-1;});check("delegation",acyclic(e)===expected,e.join(","));}
 check("negativeControls",select([["int"],["int"]],["int"])==="DUPLICATE","duplicate");
 check("negativeControls",select([["int"]],["bool"])==="NO_MATCH","no conversion");
 check("negativeControls",run(["x","x","y"]).status==="REJECT","double initialization");
 check("negativeControls",run(["readX","x","y"]).status==="REJECT","early read");
 check("negativeControls",run(["x","escape","y"]).status==="REJECT","escape");
 check("negativeControls",JSON.stringify(run(["y","x","fail"]).drop)==='["x","y"]',"reverse cleanup");
 check("negativeControls",!acyclic([1,0]),"cycle");
 return counts;
}
test('bounded struct construction v2 model', () => { console.log(verifyStructConstructionV2()); });

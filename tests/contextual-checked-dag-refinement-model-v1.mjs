// Finite signed four-bit arithmetic and eager-capture reference refinement; not compiler execution.
function verify(){
 const values=[-8,-1,0,1,7],ops=["+","-","*","/"];
 const expressions=ops.flatMap(op=>values.flatMap(a=>values.map(b=>({op,a,b}))));
 const oracle=e=>{const a=BigInt(e.a),b=BigInt(e.b);if(e.op==="/"&&b===0n)return "division_by_zero";const n=e.op==="+"?a+b:e.op==="-"?a-b:e.op==="*"?a*b:a/b;return n< -8n||n>7n?"integer_overflow":Number(n)};
 const native=e=>{let n;switch(e.op){case "+":n=e.a+e.b;break;case "-":n=e.a-e.b;break;case "*":n=e.a*e.b;break;case "/":if(e.b===0)return "division_by_zero";n=Math.trunc(e.a/e.b);break;}return n< -8||n>7?"integer_overflow":n===0?0:n};
 let count=0;const mutations={schema_order:0,skip_unused:0,wrap:0,duplicate_capture:0,early_output:0};
 function run(a,b,order,arg,mode){
  const trace=[],slots=[],out={status:"ok",output:"sentinel",trace};
  const seq=mode==="schema_order"?[0,1]:order;
  for(const k of seq){
   if(mode==="skip_unused"&&k===1)continue;
   trace.push(k);let v=native([a,b][k]);
   if(mode==="wrap"&&v==="integer_overflow"){const e=[a,b][k];let x=e.op==="+"?e.a+e.b:e.op==="-"?e.a-e.b:e.op==="*"?e.a*e.b:Math.trunc(e.a/e.b);v=((x+8)%16+16)%16-8}
   if(typeof v==="string"){out.status=v;return out;}slots[k]=v;
  }
  if(mode==="duplicate_capture")trace.push(0);
  trace.push("arg");let x=native(arg);if(typeof x==="string"){out.status=x;return out}
  trace.push("body");
  if(mode==="early_output")out.output=slots[0];
  const result=native({op:"+",a:slots[0],b:x});
  if(typeof result==="string"){out.status=result;return out}
  out.output=result;return out;
 }
 function spec(a,b,order,arg){
  const trace=[];const slots=[];
  for(const k of order){trace.push(k);const x=oracle([a,b][k]);if(typeof x==="string")return {status:x,output:"sentinel",trace};slots[k]=x}
  trace.push("arg");const x=oracle(arg);if(typeof x==="string")return {status:x,output:"sentinel",trace};
  trace.push("body");const y=oracle({op:"+",a:slots[0],b:x});return typeof y==="string"?{status:y,output:"sentinel",trace}:{status:"ok",output:y,trace};
 }
 for(const a of expressions)for(const b of expressions)for(const order of [[0,1],[1,0]])for(const arg of [{op:"+",a:1,b:0},{op:"/",a:1,b:0},{op:"+",a:7,b:1}]){
  const expected=JSON.stringify(spec(a,b,order,arg));
  if(JSON.stringify(run(a,b,order,arg,"correct"))!==expected)throw Error("DAG refinement mismatch");
  for(const m of Object.keys(mutations))if(JSON.stringify(run(a,b,order,arg,m))!==expected)mutations[m]++;
  count++;
 }
 if(Object.values(mutations).some(n=>!n))throw Error("undetected mutation");
 return {count,mutations};
}
console.log(JSON.stringify(verify(),null,2));

// Candidate Atto guest source. Host oracle execution is not Atto compilation.
const names=['snapshot','intent','seal','external','clean','locked'];
const args=names.map(n=>'int '+n).join(',');
const body=names.map(n=>`do if ${n} eq 1 then `).join('')+'return 1; '+names.map(()=> 'else return 0; fi ').join('');
const evaluate=`pub fnc evaluate(${args}): int { ${body}}`;
const cases=[];
for(let mask=0;mask<64;mask++){
    const values=names.map((_,i)=>(mask>>i)&1);
    const expected=values.reduce((a,b)=>a+b,0)===6?1:0;
    cases.push({id:`sealed-gate-${mask}`,inputs:values,source:`${evaluate}\npub fnc main(): int { return evaluate(${values.join(',')}); }\n`,expected:{kind:'return',value:String(expected)}});
}
if(cases.length!==64||cases.filter(c=>c.expected.value==='1').length!==1)throw Error('oracle');
const backend_execution=Object.fromEntries(['java','rs','llvm','net','cranelift','wasm','js','forge','wasmtime'].map(k=>[k,'NOT_EXECUTED']));
console.log(JSON.stringify({schema:'candidate-sealed-admission-i64-v1',scope:'Six abstract guards only; no authentication, filesystem or runtime safety proof. Compile and execute each guest, compare normalized return; unsupported admission is not a pass.',backend_execution,cases},null,2));

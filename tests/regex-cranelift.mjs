import {dispatchPrograms} from './regex-dispatch-ir.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const {programs,count}=await dispatchPrograms(process.argv[2]);
const data=[programs.length];
for(const p of programs){
  const width=p.bounds.length;
  data.push(p.flags[0].length,width,...p.bounds.map(b=>b[1]));
  for(let q=0;q<p.flags[0].length;q++){
    data.push(p.values[p.flags.findIndex(f=>f[q])],...p.rows.slice(q*width,(q+1)*width).reverse());
  }
  data.push(p.cases.length);
  for(const [n,want] of p.cases){
    const points=p.dynamic?Array.from(String(n),c=>c.codePointAt(0)):p.cps;
    data.push(points.length,...points,want);
  }
}
const cwd=fileURLToPath(new URL('./regex-cranelift/',import.meta.url));
const output=execFileSync('cargo',['run','--locked','--offline','-j1'],{cwd,input:data.join(' '),encoding:'utf8',timeout:600000});
assert.equal(output.trim(),String(count));
console.log('Cranelift JIT',count,'results agree');

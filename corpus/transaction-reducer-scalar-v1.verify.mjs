// Independent branch oracle for the frozen scalar corpus (not guest execution).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const data=JSON.parse(readFileSync(new URL('./transaction-reducer-scalar-v1.json',import.meta.url)));
function verify() {
 const rows=[];
 for(let bits=0;bits<16;bits++){
  const input={valid:bits&1,seen:(bits>>1)&1,equal:(bits>>2)&1,funds:(bits>>3)&1};
  const status=!input.valid?0:input.seen?(input.equal?2:0):input.funds?1:0;
  const delta=Number(status===1);
  const expected={status,revision_delta:delta,debit_after:2-delta,credit_after:delta};
  // Independently evaluate the integer equations without generated code evaluation.
  const c=input.valid*(1-input.seen)*input.funds,d=input.valid*input.seen*input.equal;
  const actual={status:c+2*d,revision_delta:c,debit_after:2-c,credit_after:c};
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("oracle disagreement");
  rows.push({inputs:input,expected});
 }
 const mutants=[
  x=>x.valid*x.funds,
  x=>(1-x.seen)*x.funds,
  x=>x.valid*(1-x.seen),
  x=>2*x.valid*x.seen
 ];
 const witnesses=mutants.map((fn,i)=>rows.filter(row=>fn(row.inputs)!==(i===3?2*Number(row.expected.status===2):row.expected.revision_delta)).length);
 if(witnesses.some(x=>x===0))throw Error("surviving control");
 return {rows,witnesses};
}
const {rows,witnesses}=verify();
assert.deepEqual(data.rows,rows);
assert.deepEqual(data.formulas,{"status":"((valid * (1 - seen) * funds) + (2 * valid * seen * equal))","revision_delta":"(valid * (1 - seen) * funds)","debit_after":"(2 - (valid * (1 - seen) * funds))","credit_after":"(valid * (1 - seen) * funds)"});
console.log(JSON.stringify({scope:'REFERENCE_ONLY',rows:rows.length,checks:rows.length*4,witnesses}));

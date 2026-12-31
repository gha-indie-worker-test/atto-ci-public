// Finite reference admission model only; not compiler refinement evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyAliasAdmission(fault=""){
  // Finite specification of name resolution and fresh-owner evidence, not compiler code.
  let cases=0, admitted=0, rejected=0, fresh=0;
  for (const form of ["prefix","qualified"]) for(const owner of ["class","actor","enum","missing"])
  for(const shadow of [false,true]) for(const explicit of [false,true]) for(const scalar of [false,true])
  for(const protectedState of [false,true]) for(const rightArity of [false,true])
  for(const nominalMatch of [false,true]) for(const callIdentity of ["generated","other"]){
    cases++;
    const ordinary = owner==="class" && explicit && scalar && !protectedState;
    // Baseline comparison is limited to the same supported explicit scalar slice.
    const selected = ordinary && (form==="prefix" || !shadow || fault==="ignore_shadow");
    const typed = selected && rightArity && (nominalMatch || fault==="erase_enum_identity");
    const proven = typed && (callIdentity==="generated" || fault==="trust_spelling");
    const expected = ordinary && (form==="prefix" || !shadow) && rightArity && nominalMatch;
    if(typed!==expected)throw Error("admission mismatch");
    if(proven && callIdentity!=="generated")throw Error("unproved fresh owner");
    if(typed && callIdentity==="generated" && !proven)throw Error("lost fresh owner");
    if(typed)admitted++;else rejected++;
    if(proven)fresh++;
  }
  return {cases,admitted,rejected,fresh};
}

test('exhaustive restricted qualified constructor admission',()=>assert.deepEqual(verifyAliasAdmission(),{"cases":1024,"admitted":6,"rejected":1018,"fresh":3}));
test('detect shadow bypass, enum erasure and spelling-only ownership witness',()=>{
  assert.throws(()=>verifyAliasAdmission("ignore_shadow"), /admission mismatch/);
  assert.throws(()=>verifyAliasAdmission("erase_enum_identity"), /admission mismatch/);
  assert.throws(()=>verifyAliasAdmission("trust_spelling"), /unproved fresh owner/);
});

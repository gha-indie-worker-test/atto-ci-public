// Bounded dispatch compatibility reference, not production compiler proof.
import test from 'node:test';
import assert from 'node:assert/strict';
function checkAliasCompatibility(fault="") {
  const forms=["prefix","direct","new","make"], owners=["ordinary","actor","enum","absent"];
  const results={cases:0,constructor:0,legacy:0,reject:0};
  function dispatch(c){
    if(c.form==="prefix")return c.owner==="ordinary"?"constructor":"reject";
    if(c.shadow && fault!=="ignore_shadow")return c.form==="make"?"legacy":"reject";
    if(c.form==="direct"&&c.callable)return "legacy";
    if(c.owner!=="ordinary")return "reject";
    if(c.form==="make"&&c.member&&fault!=="steal_factory")return "legacy";
    if(c.member||!c.explicit||!c.scalar||c.protected)return "reject";
    return "constructor";
  }
  for(const form of forms)for(const owner of owners)for(const shadow of [false,true])
  for(const callable of [false,true])for(const member of [false,true])
  for(const explicit of [false,true])for(const scalar of [false,true])
  for(const protectedState of [false,true]){
    const c={form,owner,shadow,callable,member,explicit,scalar,protected:protectedState};
    let route=dispatch(c);results.cases++;results[route]++;
    if(form!=="prefix"&&shadow&&route==="constructor")throw Error("shadowed alias");
    if(form==="make"&&owner==="ordinary"&&member&&!shadow&&route!=="legacy")throw Error("authored factory stolen");
    if(form==="direct"&&callable&&!shadow&&route!=="legacy")throw Error("ordinary callable stolen");
    if(route==="constructor"&&owner!=="ordinary")throw Error("nonclass admitted");
    if(route==="constructor"&&form!=="prefix"&&(!explicit||!scalar||protectedState||member))throw Error("unsupported alias admitted");
    const resolvedIndex=route==="constructor"?17:29;
    const fresh=route==="constructor"&&resolvedIndex===17 || fault==="spelling_fresh"&&route==="legacy";
    if(fresh&&resolvedIndex!==17)throw Error("unproved fresh root");
  }
  return results;
}
test('four spellings preserve legacy dispatch and nominal constructor boundaries',()=>assert.deepEqual(checkAliasCompatibility(),{"cases":1024,"constructor":69,"legacy":208,"reject":747}));
test('three independent dispatch/provenance mutants are detected',()=>{
  assert.throws(()=>checkAliasCompatibility("ignore_shadow"), /shadowed alias/);
  assert.throws(()=>checkAliasCompatibility("steal_factory"), /authored factory stolen/);
  assert.throws(()=>checkAliasCompatibility("spelling_fresh"), /unproved fresh root/);
});

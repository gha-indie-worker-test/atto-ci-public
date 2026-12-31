// Bounded normalized-item differential model; not production compiler evidence.
// Run: node conformance/formal/aggregate-factory-v3.mjs
function verifyAggregateFactories() {
  const kinds=["field","pair","entry"], keys=["v","V","v "], contexts=["none","record","map"], markers=["plain","record","map"];
  function oracle(items, marker, context) {
    const named=items.some(x=>x.kind==="field"), arrow=items.some(x=>x.kind==="entry");
    const rec=!arrow && marker!=="map" && (marker==="record"||named||marker==="plain"&&(context==="record"||context==="none"&&items.length>0));
    const map=!named && marker!=="record"&&(marker==="map"||arrow||marker==="plain"&&(context==="map"||context==="none"&&items.length===0));
    const candidates=[...(rec&&context!=="map"?["record"]:[]),...(map&&context!=="record"?["map"]:[])];
    if(candidates.length>1)throw Error("reference ambiguity");
    if(!candidates.length)return {kind:"reject-kind"};
    const kind=candidates[0];
    if(new Set(items.map(x=>x.key)).size!==items.length)return {kind:"reject-duplicate"};
    return {kind,fields:items.map(x=>[x.key,kind==="record"&&x.kind==="pair"?["Pair",x.key,x.value]:x.value])};
  }
  function candidate(items, marker, context, mutant=false) {
    let kind=marker==="plain"?null:marker;
    for(const x of items) {
      const next=x.kind==="field"?"record":x.kind==="entry"?"map":null;
      if(next&&kind&&next!==kind)return {kind:"reject-kind"};
      if(next)kind=next;
    }
    kind??=context==="none"?(items.length?"record":"map"):context;
    if(context!=="none"&&context!==kind)return {kind:"reject-kind"};
    const seen=new Set(), fields=[];
    for(const x of items){
      if(seen.has(x.key))return {kind:"reject-duplicate"};
      seen.add(x.key);
      fields.push([x.key,kind==="record"&&x.kind==="pair"&&!mutant?["Pair",x.key,x.value]:x.value]);
    }
    return {kind,fields};
  }
  let cases=0, accepted=0, duplicates=0, rejected=0, mutantKilled=0;
  function check(items) {
    for(const marker of markers)for(const context of contexts){
      const expected=oracle(items,marker,context), actual=candidate(items,marker,context);
      if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error(JSON.stringify({items,marker,context,expected,actual}));
      cases++;
      if(actual.kind==="reject-kind")rejected++;
      else if(actual.kind==="reject-duplicate")duplicates++;
      else accepted++;
      if(JSON.stringify(expected)!==JSON.stringify(candidate(items,marker,context,true)))mutantKilled++;
    }
    if(items.length===4)return;
    for(const kind of kinds)for(const key of keys)check([...items,{kind,key,value:items.length+1}]);
  }
  check([]);
  if(!mutantKilled||!duplicates||!accepted||!rejected)throw Error("vacuous coverage");
  return {cases,accepted,duplicateRejected:duplicates,kindRejected:rejected,mutantKilled,maxItems:4,keyDomain:keys,scope:"abstract normalized items, not source parser"};
}
console.log(JSON.stringify(verifyAggregateFactories()));

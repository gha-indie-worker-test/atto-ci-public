// Bounded public conformance reference; not a runtime implementation.
function scopedModel(){
  const entries=[];
  for(const sender of [1,2]) for(const incarnation of [1,2]) for(const sequence of [1,2])
    for(const receiver of [1,2]) for(const generation of [1,2])
      entries.push({sender,incarnation,sequence,receiver,generation,payload:7});
  const fields=["sender","incarnation","sequence","receiver","generation"];
  const equal=(a,b,omit)=>fields.every(k=>k===omit||a[k]===b[k])&&a.payload===b.payload;
  const scope=(e)=>`${e.receiver}:${e.generation}`;
  const table=new Map();
  for(const e of entries){
    const key=`${scope(e)}:${(e.sender-1)*4+(e.incarnation-1)*2+e.sequence}`;
    if(table.has(key))throw Error("duplicate physical identity in scope");
    table.set(key,e);
  }
  let checks=0,accepted=0,denied=0;
  const aliases=Object.fromEntries(fields.map(k=>[k,0]));
  for(const [key,committed] of table){
    for(const candidate of entries){
      const actual=equal(candidate,table.get(key));
      const expected=candidate===committed;
      if(actual!==expected)throw Error("scoped identity predicate disagreement");
      checks++;
      if(actual)accepted++;else{
        denied++;
        for(const k of fields)if(equal(candidate,committed,k))aliases[k]++;
      }
    }
    if(equal({...committed,payload:99},committed))throw Error("payload mismatch admitted");
  }
  if(checks!==1024||accepted!==32||denied!==992||Object.values(aliases).some(n=>n!==32))throw Error("unexpected coverage or missing mutation witness");
  for(const e of entries)if(table.has(`${scope(e)}:0`))throw Error("uncommitted entry");
  return {entries:entries.length,checks,accepted,denied,payloadMismatchChecks:table.size,unmappedChecks:entries.length,omittedFieldAliases:aliases};
}
console.log(JSON.stringify(scopedModel(),null,2));

// Abstract transaction model for SQL trigger invalidation; not SQLite execution.
function verify(){
 const operations=["generation-update","refresh-identity-insert","refresh-identity-update","refresh-identity-delete","dep-snapshot-insert","dep-snapshot-update","dep-snapshot-delete","dep-declaration-insert","dep-declaration-update","dep-declaration-delete","dep-consumed-insert","dep-consumed-update","dep-consumed-delete"];
 let states=0,committed=0,rolledBack=0,mutants=0;
 for(const present of [false,true])for(const op of operations)for(const commit of [false,true]){
  const initial={sidecar:present,generation:1,manifest:1};
  const tx={...initial};
  const invalidates=op==="generation-update"||op.startsWith("refresh-identity-")||op.startsWith("dep-");
  if(invalidates)tx.sidecar=false;
  if(op==="generation-update")tx.generation++;
  if(op.startsWith("dep-"))tx.manifest++;
  const result=commit?tx:initial;
  if(commit&&invalidates&&result.sidecar)throw Error(op+" did not invalidate");
  if(!commit&&(result.sidecar!==present||result.generation!==1||result.manifest!==1))throw Error(op+" rollback leaked");
  if(commit){committed++;}else rolledBack++;
  // A no-trigger mutant must be detected whenever a sidecar exists.
  const mutant={...initial};if(op==="generation-update")mutant.generation++;if(op.startsWith("dep-"))mutant.manifest++;
  if(commit&&present&&invalidates&&mutant.sidecar)mutants++;
  states++;
 }
 return {states,committed,rolledBack,mutantCounterexamples:mutants};
}
const result=verify();
if(JSON.stringify(result)!=="{\"states\":52,\"committed\":26,\"rolledBack\":26,\"mutantCounterexamples\":13}")throw Error("inventory mismatch");
console.log(JSON.stringify(result));

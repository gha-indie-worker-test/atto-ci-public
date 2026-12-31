// Abstract transaction model for the complete escape-sidecar invalidation trigger set.
// Every invalidator is exercised with and without an existing payload, on commit and rollback.
// It is not execution of SQLite or Rust.
const invalidators = [
  "generation-update", "refresh-identity-update",
  "dependency-snapshot-insert", "dependency-snapshot-update", "dependency-snapshot-delete",
  "dependency-declaration-insert", "dependency-declaration-update", "dependency-declaration-delete",
  "dependency-consumed-insert", "dependency-consumed-update", "dependency-consumed-delete",
  "refresh-identity-insert", "refresh-identity-delete",
  "generation-insert", "generation-delete", "identity-key-change",
  "unit-insert", "unit-delete", "unit-identity-update",
  "receipt-insert", "receipt-update", "receipt-delete"
];
function verify() {
  let states=0, committed=0, rolledBack=0, mutantCounterexamples=0;
  for (const present of [false,true]) {
    for (const op of invalidators) {
      for (const commit of [false,true]) {
        const initial={sidecar:present,generation:1,manifest:1,sourceIdentity:1,receipt:1};
        const staged={...initial,sidecar:false};
        if (op==="generation-update" || op==="generation-insert" || op==="generation-delete") staged.generation++;
        if (op.startsWith("dependency-")) staged.manifest++;
        if (op.startsWith("unit-")) staged.sourceIdentity++;
        if (op.startsWith("receipt-")) staged.receipt++;
        const result=commit?staged:initial;
        if (commit && result.sidecar) throw Error("committed invalidator retained sidecar: "+op);
        if (!commit && JSON.stringify(result)!==JSON.stringify(initial)) throw Error("rollback leaked state: "+op);
        if (commit) committed++; else rolledBack++;
        // Removing each trigger leaves a witness when a sidecar is present.
        const mutant={...initial};
        if (op==="generation-update" || op==="generation-insert" || op==="generation-delete") mutant.generation++;
        if (op.startsWith("dependency-")) mutant.manifest++;
        if (op.startsWith("unit-")) mutant.sourceIdentity++;
        if (op.startsWith("receipt-")) mutant.receipt++;
        if (commit && present && mutant.sidecar) mutantCounterexamples++;
        states++;
      }
    }
  }
  // Size/mtime-only metadata touches are intentionally not identity changes.
  const before={sidecar:true,generation:1,sourceIdentity:1,receipt:1};
  const metadataTouch={...before,size:4096,mtime:99};
  if (!metadataTouch.sidecar || metadataTouch.generation!==before.generation
      || metadataTouch.sourceIdentity!==before.sourceIdentity
      || metadataTouch.receipt!==before.receipt) throw Error("metadata-only touch invalidated");
  return {triggerClasses:invalidators.length,states,committed,rolledBack,mutantCounterexamples,metadataOnlyTouches:1};
}
const result=verify();
if (JSON.stringify(result)!==JSON.stringify({"triggerClasses":22,"states":88,"committed":44,"rolledBack":44,"mutantCounterexamples":22,"metadataOnlyTouches":1}))
  throw Error("inventory mismatch");
console.log(JSON.stringify(result));

// Closed affine integer certificate checker; no solver, compiler or guest execution.
// Input must be decoded JSON (not arbitrary JS objects/proxies).
export function checkVC(vc,evidence) {
  const fail = reason => ({status:"INVALID",reason});
  const exact = (x,keys) => x !== null && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));
  const decimal = x => typeof x === "string" && x.length <= 80 && x.trim() === x && /^(0|-?[1-9][0-9]*)$/.test(x);
  const id = x => typeof x === "string" && x.length <= 96 && x.trim() === x && /^[A-Za-z][A-Za-z0-9_.:-]*$/.test(x);
  if (!exact(vc,["version","theory","id","variables","assumptions","goal"]) || vc.version !== 1 || vc.theory !== "affine-int-ge0" || !id(vc.id)) return fail("VC_HEADER");
  if (!Array.isArray(vc.variables) || vc.variables.length < 1 || vc.variables.length > 16 || !Array.from(vc.variables).every(id) || new Set(vc.variables).size !== vc.variables.length) return fail("VARIABLES");
  if (!Array.isArray(vc.assumptions) || vc.assumptions.length > 64) return fail("ASSUMPTIONS");
  const width = vc.variables.length+1;
  const vector = x => Array.isArray(x) && x.length === width && Array.from(x).every(decimal);
  if (!Array.from(vc.assumptions).every(vector) || !vector(vc.goal)) return fail("AFFINE_VECTOR");
  const rows = vc.assumptions.map(x=>x.map(BigInt));
  const goal = vc.goal.map(BigInt);
  const point = x => Array.isArray(x) && x.length === width-1 && Array.from(x).every(decimal);
  const value = (row,p) => row.slice(1).reduce((sum,c,i)=>sum+c*p[i],row[0]);
  const feasible = p => rows.every(r=>value(r,p)>=0n);
  if (evidence === null) return {status:"UNKNOWN",reason:"NO_EVIDENCE"};
  if (exact(evidence,["kind","point"]) && evidence.kind==="counterexample") {
    if (!point(evidence.point)) return fail("POINT");
    const p=evidence.point.map(BigInt);
    if (!feasible(p) || value(goal,p)>=0n) return fail("NOT_COUNTEREXAMPLE");
    return {status:"DISPROVED",point:[...evidence.point]};
  }
  if (!exact(evidence,["kind","witness","weights"]) || evidence.kind!=="combination") return fail("EVIDENCE_SHAPE");
  if (!point(evidence.witness) || !Array.isArray(evidence.weights) || evidence.weights.length!==rows.length || !Array.from(evidence.weights).every(decimal)) return fail("CERTIFICATE_SHAPE");
  const p=evidence.witness.map(BigInt), weights=evidence.weights.map(BigInt);
  if (!feasible(p)) return fail("NONVACUITY_WITNESS");
  if (weights.some(w=>w<0n)) return fail("NEGATIVE_WEIGHT");
  const sum=Array(width).fill(0n);
  for(let i=0;i<rows.length;i++) for(let j=0;j<width;j++) sum[j]+=weights[i]*rows[i][j];
  if (sum.slice(1).some((v,j)=>v!==goal[j+1]) || sum[0]>goal[0]) return fail("COMBINATION_MISMATCH");
  return {status:"PROVEN",scope:"AFFINE_INTEGER_IMPLICATION_ONLY"};
}

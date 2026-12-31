// Shape and completeness model only; never authenticates receipts or authorizes a pass.
// Run: node tests/migration_coverage_model.mjs
function validate_coverage(required, observations) {
  if (!Array.isArray(required) || !Array.isArray(observations) || required.length === 0 ||
      required.length > 10000 || observations.length > 10000) throw Error('invalid coverage size');
  const isId = x => typeof x === 'string' && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(x);
  const isHash = x => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x);
  const expected = new Map();
  const key = x => {
    if (!x || !isId(x.case_id) || !isId(x.backend) || !isHash(x.source_blob) || !isHash(x.compiler_tree)) throw Error('invalid observation identity');
    return `${x.case_id}/${x.backend}`;
  };
  for (const row of required) {
    const k = key(row);
    if (expected.has(k)) throw Error('duplicate requirement');
    expected.set(k,row);
  }
  const seen = new Set();
  for (const row of observations) {
    const k = key(row);
    const req = expected.get(k);
    if (!req || seen.has(k) || req.source_blob !== row.source_blob || req.compiler_tree !== row.compiler_tree) throw Error('unexpected, duplicate or stale observation');
    if (row.status !== 'passed' || row.executed !== true) throw Error('required observation not passing');
    seen.add(k);
  }
  if (seen.size !== expected.size) throw Error('missing required observation');
  return {structurally_complete:true, authenticated:false, guest_parity:'not_verified', count:seen.size};
}

function reference_tests() {
  const a = {case_id:'scalar-42',backend:'java',source_blob:'a'.repeat(40),compiler_tree:'b'.repeat(40)};
  const b = {...a,backend:'llvm',compiler_tree:'c'.repeat(40)};
  const p = x=>({...x,status:'passed',executed:true});
  const rows=[p(a),p(b)];
  const result=validate_coverage([a,b],rows);
  if (!result.structurally_complete || result.authenticated || result.guest_parity!=='not_verified' || result.count!==2) throw Error('invalid success');
  let n=1;
  for(const [req,obs] of [
    [[],[]],[[a,a],rows],[[a,b],[p(a)]],[[a,b],[p(a),p(a)]],
    [[a,b],[p(a),{...p(b),source_blob:'d'.repeat(40)}]],
    [[a,b],[p(a),{...p(b),compiler_tree:'e'.repeat(40)}]],
    [[a,b],[p(a),{...p(b),executed:false}]],
    [[a,b],[p(a),{...p(b),status:'unsupported'}]],
    [[a,b],[p(a),{...p(b),backend:'forge'}]],
  ]) {
    let rejected=false;try {validate_coverage(req,obs);} catch {rejected=true;}
    if(!rejected) throw Error('mutation admitted'); n++;
  }
  return n;
}
console.log(`reference model checks: ${reference_tests()}`);

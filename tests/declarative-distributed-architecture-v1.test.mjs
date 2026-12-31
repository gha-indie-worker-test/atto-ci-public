// Host-only reference graph model and registry checks; never guest evidence.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const registry = JSON.parse(readFileSync(new URL("../contracts/declarative-distributed-architecture-v1.json", import.meta.url), "utf8"));

function makeGraph(nodes, edges) {
  if (!Array.isArray(nodes) || !Array.isArray(edges)) throw new Error("invalid graph");
  const g = new Map();
  for (const id of nodes) {
    if (typeof id !== "string" || id.length === 0 || g.has(id)) throw new Error("invalid or duplicate node");
    g.set(id, new Set());
  }
  for (const edge of edges) {
    if (!Array.isArray(edge) || edge.length !== 2 || !g.has(edge[0]) || !g.has(edge[1])) throw new Error("unknown edge endpoint");
    if (g.get(edge[0]).has(edge[1])) throw new Error("duplicate edge");
    g.get(edge[0]).add(edge[1]);
  }
  return g;
}

function witness(g, source, target, excluded = []) {
  if (!g.has(source) || !g.has(target) || excluded.some(n => !g.has(n))) throw new Error("unknown claim node");
  const blocked = new Set(excluded);
  if (blocked.has(source) || blocked.has(target)) throw new Error("gateway must not be claim endpoint");
  const parents = new Map([[source, null]]);
  const q = [source];
  for (let i = 0; i < q.length; i++) {
    const at = q[i];
    if (at === target) {
      const path = [];
      for (let n = at; n !== null; n = parents.get(n)) path.push(n);
      return path.reverse();
    }
    for (const next of [...g.get(at)].sort()) {
      if (blocked.has(next) || parents.has(next)) continue;
      parents.set(next, at);
      q.push(next);
    }
  }
  return null;
}

function canonicalGraph(g) {
  return JSON.stringify([...g.keys()].sort().map(id => [id, [...g.get(id)].sort()]));
}

function runChecks(assert, test, registry) {
  const canonical = JSON.parse(readFileSync(new URL("../contracts/architecture-gitops-v1.json", import.meta.url), "utf8"));
  function validateCatalog(r, authority) {
    assert.equal(r.status,"SUPPLEMENTAL_PROPOSED_NOT_RATIFIED");
    assert.equal(r.canonical_registry,"architecture-gitops-v1.json");
    assert.equal(Object.hasOwn(r,"backend_profiles"),false,"duplicate profile authority");
    assert.deepEqual(r.cases.map(c=>c.id),Array.from({length:36},(_,i)=>"DA"+String(i+1).padStart(2,"0")));
    for (const c of r.cases) {
      for (const field of ["positive","negative","expected_positive","expected_negative","stage"]) assert.ok(typeof c[field]==="string" && c[field].trim());
      assert.equal(c.status,"NOT_EXECUTED");
      assert.equal(Object.hasOwn(c,"backend_results"),false);
    }
    for(const key of ["host_model_is_guest_evidence","parser_rejection_is_semantic_negative","unsupported_is_pass"]) assert.equal(r.evidence_policy[key],false);
    assert.equal(r.evidence_policy.zero_step_ci,"NOT_EXECUTED");
    for(const key of ["canonical_registry_owns_backend_status","require_positive_and_negative_controls","require_exact_source_tree_compiler_artifact_and_target","require_actual_steps_and_independent_receipt_authentication"]) assert.equal(r.evidence_policy[key],true);
    assert.deepEqual([...authority.backend_profiles].sort(),["atto","cranelift","forge","hdl","java","js","llvm","mini","net","realtime","rs","rust","wasm","wasmtime"].sort());
    assert.equal(new Set(authority.backend_profiles).size,authority.backend_profiles.length);
    assert.ok(authority.cases.length>0);
    for(const c of authority.cases) assert.deepEqual(Object.keys(c.backend_results).sort(),[...authority.backend_profiles].sort());
  }
  test("supplemental catalog delegates profile identity to canonical registry", () => {
    validateCatalog(registry,canonical);
    for(const change of [
      r=>{r.backend_profiles=[]},
      r=>{r.cases[0].backend_results={java:"PASSED"}},
      r=>{r.cases[0].status="PASSED"},
      r=>{r.canonical_registry="other.json"},
      r=>{r.evidence_policy.canonical_registry_owns_backend_status=false},
      r=>{r.cases[1].id=r.cases[0].id}
    ]) { const bad=structuredClone(registry); change(bad); assert.throws(()=>validateCatalog(bad,canonical)); }
  });
  test("DA01 canonical graph permutation and changed edge", () => {
    const a = makeGraph(["C","A","B"], [["A","B"],["B","C"]]);
    const b = makeGraph(["B","C","A"], [["B","C"],["A","B"]]);
    assert.equal(canonicalGraph(a),canonicalGraph(b));
    assert.notEqual(canonicalGraph(a),canonicalGraph(makeGraph(["A","B","C"], [["A","B"],["A","C"]])));
  });
  test("DA02 transitive denied path and deterministic shortest witness", () => {
    const g=makeGraph(["A","B","C","D"],[["A","D"],["D","C"],["A","B"],["B","C"]]);
    assert.deepEqual(witness(g,"A","C"),["A","B","C"]);
    assert.equal(witness(g,"C","A"),null);
    assert.deepEqual(witness(makeGraph(["A","B","C"],[["A","B"],["B","C"],["A","C"]]),"A","C"),["A","C"]);
  });
  test("DA03 cycles terminate; added edge changes denied reachability", () => {
    assert.equal(witness(makeGraph(["A","B","C"],[["A","B"],["B","A"]]),"A","C"),null);
    assert.deepEqual(witness(makeGraph(["A","B","C"],[["A","B"],["B","A"],["B","C"]]),"A","C"),["A","B","C"]);
  });
  test("DA04 required gateway excludes only approved intermediate nodes", () => {
    const g=makeGraph(["A","B","C","G"],[["A","G"],["G","C"]]);
    assert.deepEqual(witness(g,"A","C"),["A","G","C"]);
    assert.equal(witness(g,"A","C",["G"]),null);
    assert.deepEqual(witness(makeGraph(["A","B","C","G"],[["A","G"],["G","C"],["A","B"],["B","C"]]),"A","C",["G"]),["A","B","C"]);
    assert.throws(()=>witness(g,"A","C",["A"]),/gateway/);
    assert.throws(()=>witness(g,"A","C",["missing"]),/unknown/);
  });
  test("DA08 duplicate and unresolved nodes/edges fail closed", () => {
    assert.throws(()=>makeGraph(["A","A"],[]),/duplicate node/);
    assert.throws(()=>makeGraph(["A"],[["A","B"]]),/unknown edge/);
    assert.throws(()=>makeGraph(["A","B"],[["A","B"],["A","B"]]),/duplicate edge/);
    assert.throws(()=>witness(makeGraph(["A"],[]),"A","B"),/unknown claim/);
  });
  test("exhaustive four-node graph reachability matches independent closure", () => {
    const nodes=["A","B","C","D"], possible=nodes.flatMap(a=>nodes.filter(b=>a!==b).map(b=>[a,b]));
    for(let mask=0;mask<2**possible.length;mask++){
      const edges=possible.filter((_,i)=>(mask & (1<<i))!==0), g=makeGraph(nodes,edges);
      const reach=nodes.map(a=>nodes.map(b=>a===b||edges.some(([s,t])=>s===a&&t===b)));
      for(let k=0;k<4;k++)for(let i=0;i<4;i++)for(let j=0;j<4;j++)reach[i][j] ||= reach[i][k] && reach[k][j];
      for(let i=0;i<4;i++)for(let j=0;j<4;j++){
        const p=witness(g,nodes[i],nodes[j]);
        assert.equal(p!==null,reach[i][j]);
        if(p){assert.equal(p[0],nodes[i]);assert.equal(p[p.length-1],nodes[j]);assert.equal(new Set(p).size,p.length);for(let n=1;n<p.length;n++)assert.ok(g.get(p[n-1]).has(p[n]));}
      }
    }
  });
}

runChecks(assert, test, registry);

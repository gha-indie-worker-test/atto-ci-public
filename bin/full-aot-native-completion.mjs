// Host-side native smoke evidence completion. Does not authenticate execution.
import assert from 'node:assert/strict';
import { requireForgeGuestOutput } from './full-aot-forge-output.mjs';
const digest = x => typeof x === 'string' && /^(?!0{64}$)[a-f0-9]{64}$/.test(x);
export function requireCompleteNativeCases(cases, results, profile = 'llvm-native') {
  assert.ok(profile === 'llvm-native' || profile === 'forge-native', 'unsupported native profile');
  const forge = profile === 'forge-native';
  assert.equal(cases.length, 9, 'expected nine canonical cases');
  assert.equal(results.length, cases.length, 'incomplete case results');
  const byId = new Map(results.map(r => [r.id, r]));
  assert.equal(byId.size, cases.length, 'duplicate result identity');
  const artifacts = new Map();
  for (const c of cases) {
    const r = byId.get(c.id);
    assert.ok(r && r.result === 'passed' && r.source_blob_sha === c.git_blob_sha, 'case identity mismatch: ' + c.id);
    byId.delete(c.id);
    if (c.kind === 'compiled_guest') {
      assert.ok(r.guest_executed === true && r.deterministic === true &&
        r.artifact_format === 'ELF64-x86_64' && digest(r.artifact_sha256) &&
        digest(r.source_sha256) && Number.isInteger(r.process_exit) &&
        (forge ? r.process_exit === 0 && r.main_i64 === c.expected_main_i64 && digest(r.generated_cpp_sha256) :
          r.process_exit >= 0 && r.process_exit <= 255 && String(r.process_exit) === c.expected_main_i64 &&
          !Object.hasOwn(r, 'main_i64') && !Object.hasOwn(r, 'generated_cpp_sha256')) &&
        !Object.hasOwn(r, 'no_artifact') && !Object.hasOwn(r, 'diagnostic_code'), 'invalid positive witness: ' + c.id);
      if (forge) requireForgeGuestOutput(r.main_i64, r.process_exit, r.main_i64 + '\n', '');
      const value = c.expected_main_i64;
      if (artifacts.has(r.artifact_sha256)) assert.equal(artifacts.get(r.artifact_sha256), value, 'artifact has conflicting outputs');
      artifacts.set(r.artifact_sha256, value);
    } else {
      assert.ok(c.kind === 'no_artifact' && r.guest_executed === false && r.no_artifact === true &&
        typeof r.diagnostic_code === 'string' && /^E_[A-Z0-9_]+$/.test(r.diagnostic_code) &&
        !Object.hasOwn(r, 'artifact_sha256') && !Object.hasOwn(r, 'process_exit') &&
        !Object.hasOwn(r, 'main_i64') && !Object.hasOwn(r, 'generated_cpp_sha256'), 'invalid negative witness: ' + c.id);
    }
  }
  assert.equal(byId.size, 0, 'unexpected result');
}

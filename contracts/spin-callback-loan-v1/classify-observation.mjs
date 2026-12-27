// Pure classification of adapter observations. Not an execution attestation.
export const BACKENDS = Object.freeze(['java','rs','llvm','cranelift','net','wasm','js','forge','wasmtime']);
export const EXPECTATIONS = Object.freeze({
  'local-callback-suspension':'CHECK_ACCEPT',
  'direct-callback-execution':'GUEST_RESULT_42',
  'stored-signature-characterization':'CURRENT_JAVA_REJECT_TARGET_UNRESOLVED',
  'nested-loan-storage':'SEMANTIC_REJECT',
  'captured-loan':'SEMANTIC_REJECT'
});
const oid = v => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const isCount = v => Number.isSafeInteger(v) && v >= 0;
const knownDiagnostic = v => ['E_LIFETIME','E_BORROW'].includes(v);
export function classify(c, r) {
  if (!c || !r || !Object.hasOwn(EXPECTATIONS,c.id) || c.expected !== EXPECTATIONS[c.id] || !oid(c.blob)) return 'INVALID_CASE';
  if (!BACKENDS.includes(r.backend) || r.caseId !== c.id || r.fixtureBlob !== c.blob ||
      !oid(r.compilerHead) || !oid(r.compilerTree) || !oid(r.corpusHead) || !oid(r.corpusTree)) return 'IDENTITY_MISMATCH';
  if (!isCount(r.materialSteps) || r.materialSteps === 0 || r.executed !== true) return 'NOT_EXECUTED';
  if (r.parse !== 'ACCEPT') return 'PARSE_NOT_ACCEPTED';
  if (r.check !== 'ACCEPT' && r.check !== 'REJECT') return 'CHECK_NOT_OBSERVED';
  if (r.check === 'REJECT') {
    if (!knownDiagnostic(r.diagnostic) || r.artifactEmitted !== false || r.guestExecuted !== false) return 'UNQUALIFIED_REJECTION';
    if (c.expected === 'CURRENT_JAVA_REJECT_TARGET_UNRESOLVED') return 'CHARACTERIZATION_REJECT_ONLY';
    return c.expected === 'SEMANTIC_REJECT' ? 'SEMANTIC_REJECT_OBSERVED' : 'UNEXPECTED_REJECTION';
  }
  if (c.expected === 'CURRENT_JAVA_REJECT_TARGET_UNRESOLVED') return 'CHARACTERIZATION_ACCEPT_ONLY';
  if (c.expected === 'SEMANTIC_REJECT') return 'UNEXPECTED_ACCEPTANCE';
  if (c.expected === 'CHECK_ACCEPT') return 'CHECK_ACCEPT_OBSERVED';
  if (r.guestExecuted !== true || r.guestCompleted !== true) return 'GUEST_NOT_EXECUTED';
  return r.guestValue === 42 ? 'GUEST_RESULT_OBSERVED' : 'WRONG_GUEST_RESULT';
}

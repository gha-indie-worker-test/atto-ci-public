// Pure receipt policy; no guest execution claim.
export function extractDiagnosticCodes(output) {
  return [...new Set(output.match(/\bE_[A-Z][A-Z0-9_]*\b/g) ?? [])].sort();
}
export function classify(kind,run,artifact,diagnostic,expected,diagnosticCount=diagnostic?1:0){
  if(run.error||run.signal||(run.status!==0&&run.status!==1))return "INFRA_FAILURE";
  // Any artifact path, even an empty file, symlink, or directory, violates rejection.
  if(run.status===1&&artifact.present)return "FAILED";
  if(kind==="fail"&&artifact.present)return "FAILED";
  if(run.status===0)return kind==="pass"&&artifact.regular&&artifact.size>0&&diagnosticCount===0?"COMPILED_GUEST_NOT_EXECUTED":"FAILED";
  if(diagnosticCount>1)return "REJECTED_DIAGNOSTIC_NOT_VERIFIED";
  if(diagnostic==="E_UNSUPPORTED"||diagnostic==="E_UNSUPPORTED_TYPE")return "UNSUPPORTED";
  if(kind==="pass")return "FAILED";
  return diagnostic&&expected===diagnostic?"DIAGNOSTIC_AND_ZERO_ARTIFACT_VERIFIED":"REJECTED_DIAGNOSTIC_NOT_VERIFIED";
}
export function overall(statuses){
  if(statuses.length===0||statuses.some(s=>s==="FAILED"||s==="INFRA_FAILURE"))return "FAILED";
  if(statuses.some(s=>s==="REJECTED_DIAGNOSTIC_NOT_VERIFIED"))return "INCOMPLETE";
  if(statuses.some(s=>s==="UNSUPPORTED"))return "UNSUPPORTED";
  return statuses.every(s=>s==="COMPILED_GUEST_NOT_EXECUTED"||s==="DIAGNOSTIC_AND_ZERO_ARTIFACT_VERIFIED")?"COMPILER_ONLY":"FAILED";
}

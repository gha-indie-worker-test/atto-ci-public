// Host-only correlation of independently retained identities and observations.
// No execution attestation, semantic preservation or authorization to apply edits.
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x) && !/^0+$/.test(x);
const fields = ['sourceSha256','compilerSha256','configurationSha256','exitCode','signal','processError','diagnosticsComplete','artifactPublished','stdoutEmpty','stderrBytes'];
const keys = (o,k) => o !== null && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === k.length && k.every(x=>Object.hasOwn(o,x));
function observed(p, source, expected, exit) {
  return keys(p,fields) && p.sourceSha256===source &&
    p.compilerSha256===expected.compilerSha256 && p.configurationSha256===expected.configurationSha256 &&
    p.exitCode===exit && p.signal===null && p.processError===null &&
    p.diagnosticsComplete===true && p.artifactPublished===false && p.stdoutEmpty===true &&
    Number.isSafeInteger(p.stderrBytes) && !Object.is(p.stderrBytes,-0) &&
    (exit===0 ? p.stderrBytes===0 : p.stderrBytes>0 && p.stderrBytes<=1048576);
}
export function correlatePortableRepair({expected, preview, before, after} = {}) {
  if (!keys(expected,['originalSha256','proposedSha256','compilerSha256','configurationSha256','currentSourceSha256']) ||
      !Object.values(expected).every(digest) || expected.originalSha256===expected.proposedSha256 ||
      expected.currentSourceSha256!==expected.originalSha256 ||
      preview?.schema!=='atto.portable-fix-preview.v1' || preview.originalSha256!==expected.originalSha256 ||
      preview.proposedSha256!==expected.proposedSha256 || preview.canApply!==false ||
      preview.verifiedApplicability!==false || preview.requiresCompilerRecheck!==true ||
      preview.requiresFreshSourceCheck!==true) return 'NOT_VERIFIED';
  if (!observed(before,expected.originalSha256,expected,1)) return 'NOT_VERIFIED';
  if (observed(after,expected.proposedSha256,expected,0)) return 'DECLARED_ACCEPTED';
  if (observed(after,expected.proposedSha256,expected,1)) return 'DECLARED_REJECTED';
  return 'NOT_VERIFIED';
}

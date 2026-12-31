// Portable paired check process evidence. The semantic JSONL oracle is separate.
// The v1 pilot reserves exit 0 for acceptance, 1 for a source rejection,
// and 2 (or any other status) for incomplete or non-semantic evidence.
const LIMIT = 1024 * 1024;
function complete(p) {
  return !!p && p.signal === null && p.processError === null &&
    p.diagnosticsComplete === true && p.artifactPublished === false &&
    p.stdoutEmpty === true && p.stderrBytes instanceof Uint8Array &&
    p.stderrBytes.length <= LIMIT;
}
export function positiveProcessOK(p) {
  return complete(p) && p.exitCode === 0 && p.stderrBytes.length === 0;
}
export function negativeProcessOK(p) {
  return complete(p) && p.exitCode === 1 && p.stderrBytes.length > 0;
}

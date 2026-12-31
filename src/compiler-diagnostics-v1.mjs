// Semantic projection oracle; not an authenticated process runner.
import {lookupDiagnostic} from './diagnostic-registry-v1.mjs';
import {parseStrictJsonl} from './structured-json-observability-v1.mjs';
const keys = (o,names) => !!o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===names.length && names.every(k=>Object.hasOwn(o,k));
// The caller must separately authenticate exact source/executable/exit/artifact evidence.
const CODE = 'ATTO-E-NAME-UNRESOLVED';
const encoder = new TextEncoder();
const byteLength = s => encoder.encode(s).length;
const isText = s => typeof s === 'string' && s.trim().length > 0 &&
  byteLength(s) <= 4096 && new TextDecoder('utf-8',{ignoreBOM:true}).decode(encoder.encode(s))===s && !/[\u0000-\u001f\u007f-\u009f]/u.test(s);
const identifier = s => typeof s === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(s);
// Same logical-unit byte budget as the source-bound preview contract.
const fileId = s => typeof s === 'string' && s.length <= 512 &&
  byteLength(s) <= 512 && new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(encoder.encode(s))===s &&
  !/[\\:\u0000-\u001f\u007f-\u009f]/u.test(s) &&
  s.split('/').every(p => p !== '' && p !== '.' && p !== '..');
const boundary = (b, i) => Number.isSafeInteger(i) && !Object.is(i,-0) && i >= 0 && i <= b.length &&
  (i === b.length || (b[i] & 0xc0) !== 0x80);
function spanOK(span, file, bytes) {
  return keys(span,['file','startByte','endByte']) &&
    span.file === file && boundary(bytes, span.startByte) &&
    boundary(bytes, span.endByte) && span.startByte <= span.endByte;
}

// Deliberately narrow: one source file, one expected primary error, no fix edits.
// Fail closed on unsupported shapes rather than claiming general profile validation.
export function qualifiesUnresolvedName({source, file, expected, records, exitCode,
  signal = null, processError = null, artifactPublished, diagnosticsComplete} = {}) {
  if (typeof source !== 'string' || !fileId(file) || !identifier(expected?.subject) ||
      diagnosticsComplete !== true || artifactPublished !== false ||
      !Number.isSafeInteger(exitCode) || exitCode <= 0 || signal !== null ||
      processError !== null || !Array.isArray(records) || records.length === 0 ||
      records.length > 256) return false;
  const bytes = encoder.encode(source);
  if (!spanOK({file, startByte: expected.startByte, endByte: expected.endByte}, file, bytes))
    return false;
  // TextEncoder replaces unpaired surrogates; never admit such a source snapshot.
  if (new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes) !== source) return false;
  let total = 0, errorCount = 0;
  for (const r of records) {
    if (!keys(r,['schemaVersion','code','severity','phase','message','subject','primary','related','fixes']) ||
        r.schemaVersion !== 1 || lookupDiagnostic(r.code)?.domain !== 'compiler' || lookupDiagnostic(r.code)?.phase !== r.phase || !['error','warning','note','help'].includes(r.severity) ||
        !isText(r.message) || !(r.subject === null || identifier(r.subject)) ||
        !Array.isArray(r.related) || r.related.length > 32 ||
        !Array.isArray(r.fixes) || r.fixes.length !== 0) return false;
    // Re-serialized semantic size is a lower-scope check, not raw-wire byte validation.
    let size;
    try { size = byteLength(JSON.stringify(r)); } catch { return false; }
    total += size + 1;
    if (size > 65536 || total > 1048576) return false;
    if (!spanOK(r.primary, file, bytes)) return false;
    for (const rel of r.related)
      if (!keys(rel,['span','message']) || !isText(rel.message) || !spanOK(rel.span, file, bytes)) return false;
    // Infrastructure and capability failures cannot be evidence even if mislabeled.
    if (!lookupDiagnostic(r.code).sourceRejection) return false;
    if (r.severity !== 'error') continue;
    errorCount++;
    if (r.code !== CODE || r.subject !== expected.subject ||
        r.primary.startByte !== expected.startByte || r.primary.endByte !== expected.endByte ||
        new TextDecoder().decode(bytes.subarray(r.primary.startByte,r.primary.endByte)) !== expected.subject)
      return false;
  }
  return errorCount === 1;
}

// Wire admission is separate from parsed-record semantic checks. Do not let
// stdout, JSON.parse rounding, duplicate keys or incomplete framing qualify.
export function qualifiesUnresolvedNameJsonl({stderrBytes, ...observation} = {}) {
  try { return qualifiesUnresolvedName({...observation,records:parseStrictJsonl(stderrBytes)}); }
  catch { return false; }
}

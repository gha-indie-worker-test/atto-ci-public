// Read-only single-source preview; never grants authority to apply a fix.
import {createHash} from 'node:crypto';
const hash = b => createHash('sha256').update(b).digest('hex');
const LIMIT = 65536;
const keys = (o, k) => o !== null && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === k.length && k.every(x => Object.hasOwn(o, x));
function bytes(s, max) {
  if (typeof s !== 'string' || s.length > max) throw Error('INVALID_TEXT');
  const b = Buffer.from(s);
  if (b.length > max || b.toString('utf8') !== s || s.includes('\0')) throw Error('INVALID_TEXT');
  return b;
}
function boundary(b, i) {
  return Number.isSafeInteger(i) && !Object.is(i, -0) && i >= 0 && i <= b.length &&
    (i === b.length || (b[i] & 192) !== 128) &&
    !(i > 0 && b[i-1] === 13 && b[i] === 10);
}
export function previewPortableFix({source, file, expectedSourceSha256, fix} = {}) {
  const original = bytes(source, LIMIT);
  if (typeof file !== 'string' || file.length > 512 || /[\\:\x00-\x1f\x7f-\x9f]/u.test(file) ||
      file.split('/').some(p => !p || p === '.' || p === '..')) throw Error('INVALID_FILE');
  bytes(file, 512);
  if (hash(original) !== expectedSourceSha256) throw Error('STALE_SOURCE');
  if (!keys(fix, ['title','applicability','edits']) ||
      !['machine-applicable','maybe-incorrect'].includes(fix.applicability) ||
      typeof fix.title !== 'string' || !fix.title.trim() || /[\x00-\x1f\x7f-\x9f]/u.test(fix.title) ||
      !Array.isArray(fix.edits) || !fix.edits.length || fix.edits.length > 64) throw Error('INVALID_FIX');
  bytes(fix.title, 4096);
  const edits = [];
  let replacementBudget = 0;
  for (const e of fix.edits) {
    if (!keys(e, ['span','replacement']) || !keys(e.span, ['file','startByte','endByte'])) throw Error('INVALID_EDIT');
    const {file: unit, startByte: start, endByte: end} = e.span;
    if (unit !== file || !boundary(original,start) || !boundary(original,end) || start > end) throw Error('INVALID_SPAN');
    const replacement = bytes(e.replacement, LIMIT);
    replacementBudget += replacement.length;
    if (replacementBudget > LIMIT) throw Error('EDIT_BUDGET');
    if (original.subarray(start,end).equals(replacement)) throw Error('NO_OP');
    edits.push({start,end,replacement});
  }
  edits.sort((a,b) => a.start-b.start || a.end-b.end);
  let cursor=0, length=original.length;
  const parts=[];
  for (let i=0; i<edits.length; i++) {
    const {start,end,replacement}=edits[i];
    if (start<cursor || (i>0 && start===edits[i-1].start)) throw Error('OVERLAP');
    parts.push(original.subarray(cursor,start),replacement);
    length += replacement.length-(end-start);
    cursor=end;
  }
  if (length>LIMIT) throw Error('RESULT_BUDGET');
  parts.push(original.subarray(cursor));
  const proposed=Buffer.concat(parts,length);
  if (proposed.equals(original)) throw Error('NO_OP');
  return {schema:'atto.portable-fix-preview.v1',file,originalSha256:expectedSourceSha256,
    proposedSha256:hash(proposed),proposedSource:proposed.toString('utf8'),
    declaredApplicability:fix.applicability,verifiedApplicability:false,canApply:false,
    requiresCompilerRecheck:true,requiresFreshSourceCheck:true};
}

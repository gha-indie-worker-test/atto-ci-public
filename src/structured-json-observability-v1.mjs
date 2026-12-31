// Strict bounded host export profile; not a runtime recorder, OTLP or proof of delivery.
import {lookupDiagnostic} from './diagnostic-registry-v1.mjs';
const utf8 = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const bytes = s => Buffer.byteLength(s,'utf8');
const clean = (s,n) => typeof s === 'string' && s.trim().length > 0 &&
  bytes(s) <= n && !/[\u0000-\u001f\u007f-\u009f]/u.test(s) &&
  utf8.decode(Buffer.from(s)) === s;
const opaque = s => typeof s === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(s);
const hex = (s,n) => typeof s === 'string' && s.length === n && /^[0-9a-f]+$/.test(s) && !/^0+$/.test(s);
const nullable = (v,check) => v === null || check(v);
const u64 = s => typeof s === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(s) && BigInt(s)<=18446744073709551615n;
const positive = s => u64(s) && s !== '0';
const rid = s => typeof s === 'string' && /^rid_[0-9a-f]{32}$/.test(s);
const sid = s => typeof s === 'string' && /^sid_[0-9a-f]{32}$/.test(s);
const keys = (o,names) => o !== null && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === names.length && names.every(k=>Object.hasOwn(o,k));
const base = 'schema kind runtime_id boot_id build_id code_generation_id seq trace_id span_id routine_id site_id actor_id actor_generation'.split(' ');
const frame = f => keys(f,['routine_id','site_id','code_generation_id']) &&
  nullable(f.routine_id,rid) && nullable(f.site_id,sid) && opaque(f.code_generation_id);
const link = l => keys(l,['trace_id','span_id']) && hex(l.trace_id,32) && hex(l.span_id,16);
function validate(r) {
  const extra = {error:['code','severity','message','frames','frames_complete'],
    span_start:['name','parent_span_id','links'],span_end:['name','parent_span_id','links','outcome'],loss:['dropped']};
  if (!r || typeof r.kind !== 'string' || !Object.hasOwn(extra,r.kind) || !keys(r,[...base,...extra[r.kind]]) ||
    r.schema !== 'atto.observability.v1' || !opaque(r.runtime_id) || !opaque(r.boot_id) ||
    typeof r.build_id !== 'string' || !/^[0-9a-f]{64}$/.test(r.build_id) ||
    !opaque(r.code_generation_id) || !u64(r.seq) ||
    !nullable(r.trace_id,s=>hex(s,32)) || !nullable(r.span_id,s=>hex(s,16)) ||
    (r.trace_id===null)!==(r.span_id===null) ||
    !nullable(r.routine_id,rid) || !nullable(r.site_id,sid) ||
    !nullable(r.actor_id,opaque) || !nullable(r.actor_generation,positive) ||
    (r.actor_id===null)!==(r.actor_generation===null)) return false;
  if (r.kind==='loss') return positive(r.dropped);
  if (r.kind==='error') return lookupDiagnostic(r.code)?.domain==='runtime' &&
    r.severity==='error' && clean(r.message,4096) && Array.isArray(r.frames) &&
    r.frames.length<=32 && r.frames.every(frame) && typeof r.frames_complete==='boolean';
  return r.trace_id!==null && clean(r.name,256) &&
    nullable(r.parent_span_id,s=>hex(s,16)) && r.parent_span_id!==r.span_id &&
    Array.isArray(r.links) && r.links.length<=32 && r.links.every(link) &&
    (r.kind!=='span_end'||['ok','error','cancelled','unknown'].includes(r.outcome));
}
// Scan strict JSON grammar before JSON.parse. Keys are decoded before comparison
// so escaped aliases cannot bypass duplicate detection. Depth is checked before recursion.
function checkGrammar(s) {
  let i=0;
  const ws=()=>{while(i<s.length && /[ \t\r\n]/.test(s[i]))i++;};
  const fail=()=>{throw new Error('INVALID_JSON');};
  const token=re=>{re.lastIndex=i;const m=re.exec(s);if(!m)fail();i=re.lastIndex;return m[0];};
  const str=()=>{const v=JSON.parse(token(/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y));
    if(utf8.decode(Buffer.from(v))!==v)fail();return v;};
  function value(d){
    if(d>16)fail();ws();
    if(s[i]==='{'){
      i++;ws();const seen=new Set();if(s[i]==='}'){i++;return;}
      for(;;){ws();const k=str();if(seen.has(k))fail();seen.add(k);
        ws();if(s[i++]!==':')fail();value(d+1);ws();
        if(s[i]==='}'){i++;return;}if(s[i++]!==',')fail();}
    }
    if(s[i]==='['){
      i++;ws();if(s[i]===']'){i++;return;}
      for(;;){value(d+1);ws();if(s[i]===']'){i++;return;}if(s[i++]!==',')fail();}
    }
    if(s[i]==='"'){str();return;}
    const t=token(/(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/y);
    if(!['true','false','null'].includes(t)&&(!/^(0|[1-9][0-9]*)$/.test(t)||!Number.isSafeInteger(Number(t))))fail();
  }
  value(1);ws();if(i!==s.length)fail();
}
// Both v1 profiles use only canonical nonnegative safe integer JSON numbers.
// Larger counters are decimal strings. Reject rounding aliases before JSON.parse.
export function parseStrictJsonl(input){
  if(!(input instanceof Uint8Array)||input.length===0||input.length>1048576||
    input[input.length-1]!==10)throw new Error('INVALID_CHUNK');
  const s=utf8.decode(input);
  if(s.startsWith('\uFEFF'))throw new Error('BOM');
  const lines=s.slice(0,-1).split('\n');
  if(lines.length>256)throw new Error('TOO_MANY_RECORDS');
  return lines.map(line=>{
    if(!line||line.endsWith('\r')||bytes(line)>65536)throw new Error('INVALID_RECORD');
    checkGrammar(line);
    const r=JSON.parse(line);
    if(!r||typeof r!=='object'||Array.isArray(r))throw new Error('INVALID_RECORD');
    return r;
  });
}
export function parseObservabilityChunk(input){
  const records=[];
  const last=new Map();
  let observedLoss=false;
  for(const r of parseStrictJsonl(input)){
    if(!validate(r))throw new Error('INVALID_PROFILE');
    const stream=JSON.stringify([r.runtime_id,r.boot_id]);
    const seq=BigInt(r.seq);
    if(last.has(stream)){
      const prev=last.get(stream);
      if(seq<=prev)throw new Error('NON_MONOTONIC_SEQUENCE');
      if(seq!==prev+1n)observedLoss=true;
    }
    last.set(stream,seq);
    if(r.kind==='loss')observedLoss=true;
    records.push(r);
  }
  // No external start/end receipt, so this parser never claims a complete trace.
  return {records,observedLoss,complete:false};
}

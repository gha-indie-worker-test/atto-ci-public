// Candidate full-width, single-domain trace contract. JSON data only.
// A settled event attests physical quiescence; this checker cannot establish it.
const MAX = (1n << 64n) - 1n;
function u64(x) {
  if (typeof x !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(x)) return null;
  const n = BigInt(x);
  return n <= MAX ? n : null;
}
const shape = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).sort().join(',') === keys;
export function checkTraceV2(input) {
  const fail = (reason, index) => ({status:'invalid', reason, index});
  if (!shape(input, 'byteLimit,events,itemLimit,schema') || input.schema !== 'reactor-credit-v2' || !Array.isArray(input.events) || input.events.length > 65536) return fail('shape', -1);
  const ic = u64(input.itemLimit), bc = u64(input.byteLimit);
  if (ic === null || bc === null) return fail('limit', -1);
  const active = new Map(), high = new Map();
  let items=0n, bytes=0n, issued=0n, peakItems=0n, peakBytes=0n, closed=false, admits=0, settlements=0, rejects=0;
  for (let i=0;i<input.events.length;i++) {
    const e=input.events[i];
    if (!e || e.seq !== i) return fail('sequence',i);
    if (e.action==='close') {
      if (!shape(e,'action,seq') || closed) return fail('close',i);
      closed=true; continue;
    }
    const keys=e.action==='reject'?'action,bytes,generation,reason,seq,slot,ticket':e.action==='settle'?'action,bytes,generation,quiet,seq,slot,ticket':'action,bytes,generation,seq,slot,ticket';
    if (!shape(e,keys) || typeof e.slot!=='string' || !/^[A-Za-z0-9_-]{1,64}$/.test(e.slot)) return fail('event shape',i);
    const g=u64(e.generation), t=u64(e.ticket), w=u64(e.bytes);
    if (g===null || g===0n || t===null || t===0n || w===null) return fail('u64 identity or charge',i);
    const entry=active.get(e.slot), prev=high.get(e.slot)??0n;
    if (e.action==='admit'||e.action==='reject') {
      // Ticket is the next global admission identity, not a reservation on rejection.
      const reason=closed?'closed':entry?'busy':g<=prev?'generation':issued===MAX?'exhausted':t!==issued+1n?'ticket':items===ic?'items':w>bc-bytes?'bytes':null;
      if (e.action==='reject') {
        if (reason===null || reason!==e.reason) return fail('incorrect rejection',i);
        rejects++; continue;
      }
      if (reason!==null) return fail('invalid admission:'+reason,i);
      active.set(e.slot,{g,t,w,terminal:false}); high.set(e.slot,g); issued=t;
      items++; bytes+=w; admits++;
      if (items>peakItems) peakItems=items;
      if (bytes>peakBytes) peakBytes=bytes;
    } else {
      if (!entry || entry.g!==g || entry.t!==t || entry.w!==w) return fail('identity or charge',i);
      if (['cancel','complete','fail'].includes(e.action)) {
        if (entry.terminal) return fail('duplicate terminal',i);
        entry.terminal=true;
      } else if (e.action==='settle') {
        if (!entry.terminal || e.quiet!==true) return fail('unqualified settlement',i);
        active.delete(e.slot); items--; bytes-=w; settlements++;
      } else return fail('unknown action',i);
    }
    if (items!==BigInt(active.size) || bytes<0n || bytes>bc || items>ic) return fail('accounting',i);
  }
  if (items!==0n || bytes!==0n || active.size!==0 || admits!==settlements) return fail('not drained',input.events.length);
  if (!admits) return fail('empty coverage',input.events.length);
  return {status:'valid',peakItems:peakItems.toString(),peakBytes:peakBytes.toString(),admits,settlements,rejects,closed};
}

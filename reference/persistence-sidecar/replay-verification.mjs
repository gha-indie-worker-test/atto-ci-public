// Trusted host reference; a reducer's purity must be established separately.
import {createHash} from 'node:crypto';
const fail=code=>{throw new Error(code)};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const hash=parts=>createHash('sha256').update(JSON.stringify(parts),'utf8').digest('hex');
const bounded=b=>Buffer.isBuffer(b)&&b.length<=1048576;
export function replayAndDigest({scope,events,initial,reduce,version,schemaVersion,checkpoint=null}) {
  if(!Array.isArray(scope)||scope.length!==3||!scope.every(s=>typeof s==='string'&&s.length>0&&Buffer.byteLength(s)<=128)||!uint(version)||version>262144||!uint(schemaVersion)||schemaVersion<1||!bounded(initial)||typeof reduce!=='function')fail('INVALID_REPLAY_CONFIG');
  if(checkpoint&&(!uint(checkpoint.version)||checkpoint.version<1||checkpoint.version>version||!bounded(checkpoint.payload)))fail('INVALID_REPLAY_CHECKPOINT');
  let state=Buffer.from(initial),head=hash(['atto.event.chain.v1',...scope]),seen=0,total=0;
  for(const e of events){
    if(!e||e.version!==seen+1||e.version>version||e.schemaVersion!==schemaVersion||typeof e.opId!=='string'||!e.opId||Buffer.byteLength(e.opId)>128||!bounded(e.payload)||e.payload.length>16777216-total)fail('INVALID_REPLAY_EVENT');
    const event=Buffer.from(e.payload);total+=event.length;seen++;
    head=hash(['atto.event.link.v1',head,e.version,e.schemaVersion,e.opId,event.toString('base64')]);
    const next=reduce(Buffer.from(state),Buffer.from(event));
    if(!bounded(next))fail('INVALID_REDUCER_RESULT');
    state=Buffer.from(next);
    if(checkpoint&&seen===checkpoint.version&&!state.equals(checkpoint.payload))fail('CHECKPOINT_REPLAY_MISMATCH');
  }
  if(seen!==version)fail('JOURNAL_GAP');
  return {version,head,state};
}
export function verifyAnchor(actual,anchor){
  if(!actual||!anchor||!uint(anchor.version)||!uint(actual.version)||!/^[0-9a-f]{64}$/.test(anchor.head??'')||!/^[0-9a-f]{64}$/.test(actual.head??'')||actual.version!==anchor.version||actual.head!==anchor.head)fail('ANCHOR_MISMATCH');
  return true;
}

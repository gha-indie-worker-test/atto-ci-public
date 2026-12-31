import {envelope} from './transactional-inbox.mjs';
import {verifyReceipt} from './receipt-auth.mjs';
import {completeWithReceipt} from './key-governance.mjs';
// One bounded discovery page. Caller binds consumer routing immutably to the
// stream; one message has one consumer in this v1 contract. A pinned Ed25519 consumer key authenticates receipts; transport still
// must authenticate the sender and authorize the route.
export async function dispatchPage({provider,scope,consumerId,owner,ttlMs,send,consumerPublicKey,receiptPolicy,afterVersion=0,throughVersion,signal,canSend=()=>true}) {
  if(typeof send!=='function'||(!receiptPolicy&&(consumerPublicKey?.type!=='public'||consumerPublicKey.asymmetricKeyType!=='ed25519')))throw Error('INVALID_TRANSPORT');
  if(signal?.aborted)return {afterVersion,throughVersion,done:false,interrupted:true,results:[]};
  provider.bindConsumer({...scope,consumerId});
  const page=provider.discover({...scope,afterVersion,throughVersion,limit:1});
  const results=[];
  for(const item of page.messages){
    if(signal?.aborted||!canSend())return {afterVersion,throughVersion:page.throughVersion,done:false,interrupted:true,results};
    const request={...scope,opId:item.opId,ordinal:item.ordinal,consumerId,owner,ttlMs};
    const lease=provider.claim(request);
    if(lease.status!=='claimed'){results.push({item,status:lease.status});continue;}
    const message={...scope,opId:item.opId,ordinal:item.ordinal,consumerId,payload:Buffer.from(lease.payload)};
    const expected=envelope(message);
    let receipt;
    try {receipt=await send(message,signal);}catch {results.push({item,status:'outcome_unknown'});if(signal?.aborted)return {afterVersion,throughVersion:page.throughVersion,done:false,interrupted:true,results};continue;}
    if(signal?.aborted){results.push({item,status:'outcome_unknown'});return {afterVersion,throughVersion:page.throughVersion,done:false,interrupted:true,results};}
    if(receiptPolicy){
      const completion=completeWithReceipt(receiptPolicy,receipt,expected,()=>provider.complete({...request,generation:lease.generation}));
      results.push({item,status:completion.status,duplicate:receipt?.duplicate===true});continue;
    }
    if(!verifyReceipt(consumerPublicKey,receipt)||receipt.digest!==expected.digest||JSON.stringify(receipt.key)!==JSON.stringify(expected.key)) {results.push({item,status:'unverified_receipt'});continue;}
    // No ACK on timeout, stale ownership, failed receipt authentication, or
    // ambiguous consumer outcome. Expired claims are rediscovered on next sweep.
    const completion=provider.complete({...request,generation:lease.generation});
    results.push({item,status:completion.status,duplicate:receipt.duplicate===true});
  }
  return {afterVersion:page.afterVersion,throughVersion:page.throughVersion,done:page.done,results};
}

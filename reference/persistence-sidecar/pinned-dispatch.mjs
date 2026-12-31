// Trusted host adapter. Consumer transport authenticates sender separately.
import {createHash,verify} from 'node:crypto';
const fail=c=>{throw Error(c)};
export async function dispatchPinnedPage({provider,scope,consumerId,owner,ttlMs,publicKey,send,signal,afterVersion=0,throughVersion}) {
  if(publicKey?.type!=='public'||publicKey.asymmetricKeyType!=='ed25519'||typeof send!=='function')fail('INVALID_TRANSPORT');
  if(signal?.aborted)return {afterVersion,throughVersion,done:false,interrupted:true,results:[]};
  provider.bindDeliveryConsumer({...scope,consumerId});
  const page=provider.discoverOutbox({...scope,afterVersion,throughVersion,limit:1}),results=[];
  for(const item of page.messages){
    if(signal?.aborted)return {afterVersion,throughVersion:page.throughVersion,done:false,interrupted:true,results};
    const request={...scope,consumerId,owner,ttlMs,opId:item.opId,ordinal:item.ordinal};
    const lease=provider.claimDelivery(request);
    if(lease.status!=='claimed'){results.push({item,status:lease.status});continue;}
    const payload=Buffer.from(lease.payload),key=[scope.tenantId,scope.actor,scope.stateName,item.opId,item.ordinal,consumerId];
    const digest=createHash('sha256').update(JSON.stringify(['atto.delivery.message.v1',key,payload.toString('base64')])).digest('hex');
    let r;
    try{r=await send({...scope,consumerId,opId:item.opId,ordinal:item.ordinal,payload},signal)}catch{results.push({item,status:'outcome_unknown'});continue;}
    if(signal?.aborted)return {afterVersion,throughVersion:page.throughVersion,done:false,interrupted:true,results};
    let valid=false;
    try{
      if(r?.status==='committed'&&JSON.stringify(r.key)===JSON.stringify(key)&&r.digest===digest&&typeof r.duplicate==='boolean'&&typeof r.signature==='string'&&r.signature.length===88){
        const sig=Buffer.from(r.signature,'base64');
        valid=sig.length===64&&sig.toString('base64')===r.signature&&verify(null,Buffer.from(JSON.stringify(['atto.delivery.receipt.v1',key,digest,r.duplicate])),publicKey,sig);
      }
    }catch{}
    if(!valid){results.push({item,status:'unverified_receipt'});continue;}
    const done=provider.completeDelivery({...request,generation:lease.generation});
    results.push({item,status:done.status,duplicate:r.duplicate});
  }
  return {afterVersion:page.afterVersion,throughVersion:page.throughVersion,done:page.done,results};
}

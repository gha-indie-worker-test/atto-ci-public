// Trusted host signing key and pinned consumer public key, provisioned out of band.
// No keys are generated or stored by this module. Receipt only signed after COMMIT.
import {sign,verify} from 'node:crypto';
const fail=code=>{throw Error(code)};
function wire(r) {
  if(!r||r.status!=='committed'||!Array.isArray(r.key)||r.key.length!==6||typeof r.duplicate!=='boolean'||typeof r.digest!=='string'||!/^[0-9a-f]{64}$/.test(r.digest))fail('INVALID_RECEIPT');
  return Buffer.from(JSON.stringify(['atto.delivery.receipt.v1',r.key,r.digest,r.duplicate]),'utf8');
}
export function signReceipt(privateKey,receipt) {
  if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')fail('INVALID_SIGNING_KEY');
  return {...receipt,signature:sign(null,wire(receipt),privateKey).toString('base64')};
}
export function verifyReceipt(publicKey,receipt) {
  if(publicKey?.type!=='public'||publicKey.asymmetricKeyType!=='ed25519')return false;
  try{
    if(typeof receipt?.signature!=='string'||receipt.signature.length!==88)return false;
    const sig=Buffer.from(receipt.signature,'base64');
    if(sig.length!==64||sig.toString('base64')!==receipt.signature)return false;
    return verify(null,wire(receipt),publicKey,sig);
  }catch{return false;}
}

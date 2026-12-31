import {make_path_evidence,check_path_evidence} from './path-evidence.mjs';
export function bind_architecture_verifier(arch) {
 if(!arch||typeof arch.normalize_architecture!=="function"||typeof arch.architecture_fingerprint!=="function")throw Error("canonical architecture module required");
 const scope=(input,from,to,excluded)=>{
  const normalized=arch.normalize_architecture(input);
  if(normalized.graph.complete!==true)throw Error("incomplete graph");
  const fingerprint=arch.architecture_fingerprint(normalized);
  if(typeof fingerprint!=="string"||!(/^[0-9a-f]{64}$/).test(fingerprint))throw Error("invalid fingerprint");
  return {normalized,fingerprint,from,to,excluded};
 };
 const issue=(input,from,to,excluded=null)=>{
  const s=scope(input,from,to,excluded);
  const evidence=make_path_evidence(s.normalized.graph,from,to,excluded);
  return {version:1,architecture_id:s.normalized.architecture_id,fingerprint:s.fingerprint,from,to,excluded,evidence};
 };
 const check=(input,from,to,excluded,receipt)=>{
  const s=scope(input,from,to,excluded);
  const keys=["version","architecture_id","fingerprint","from","to","excluded","evidence"];
  if(!receipt||typeof receipt!=="object"||Array.isArray(receipt)||Object.keys(receipt).length!==keys.length||keys.some(k=>!Object.hasOwn(receipt,k)))return false;
  if(receipt.version!==1||receipt.architecture_id!==s.normalized.architecture_id||receipt.fingerprint!==s.fingerprint||receipt.from!==from||receipt.to!==to||receipt.excluded!==excluded)return false;
  return check_path_evidence(s.normalized.graph,from,to,excluded,receipt.evidence);
 };
 return {issue,check};
}

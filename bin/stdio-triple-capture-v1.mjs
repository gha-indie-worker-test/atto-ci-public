// Byte-level oracle only. Callers must independently attest actual guest execution.
const fields=['stdout','stderr','stdmeta'];
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
export function verifyTripleStdioCapture(expected,actual){
 if(!expected||!actual||typeof actual!=='object')throw new TypeError('capture and expectation required');
 const allowed=['exitCode','admissionFailure',...fields];
 if(Object.keys(actual).length!==allowed.length||allowed.some(k=>!own(actual,k)))throw Error('capture fields missing or unexpected');
 if(!Number.isInteger(actual.exitCode)||actual.exitCode!==expected.exitCode)throw Error('exit disposition mismatch');
 if(actual.admissionFailure!==expected.admissionFailure)throw Error('admission disposition mismatch');
 for(const k of fields){
  const hex=expected[k+'_hex'],bytes=actual[k];
  if(typeof hex!=='string'||!/^(?:[0-9a-f]{2})*$/.test(hex))throw Error('invalid expected hex: '+k);
  if(!(bytes instanceof Uint8Array))throw Error('non-byte capture: '+k);
  if(bytes.length!==hex.length/2)throw Error('capture length mismatch: '+k);
  for(let i=0;i<bytes.length;i++)if(bytes[i]!==Number.parseInt(hex.slice(i*2,i*2+2),16))throw Error('capture byte mismatch: '+k);
 }
 return true;
}

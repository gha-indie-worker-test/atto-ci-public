// Reference-only evidence binding; caller supplies trusted expected inputs.
// Hash equality is not authentication or generated-code verification.
import { createHash } from 'node:crypto';
import { checkVC } from './cbc-affine-vc-v1.mjs';
const exact = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));
const digest = x => typeof x === 'string' && x.length === 64 && /^[0-9a-f]+$/.test(x);
const token = x => typeof x === 'string' && x.length <= 96 && x.trim() === x && /^[A-Za-z][A-Za-z0-9_.:-]*$/.test(x);
const invalid = reason => ({status:'INVALID',reason});
const bytes = x => Buffer.from(JSON.stringify(x), 'utf8');
export function bindingDigest(vc, context) {
  if (checkVC(vc,null).status !== 'UNKNOWN') throw Error('INVALID_VC');
  if (!exact(context,['semantic','compiler','checker','target','dependencies']) || ![context.semantic,context.compiler,context.checker].every(digest) || !token(context.target)) throw Error('INVALID_CONTEXT');
  const deps = context.dependencies;
  if (!Array.isArray(deps) || deps.length > 128) throw Error('INVALID_DEPENDENCIES');
  for(let i=0;i<deps.length;i++) {
    const d=deps[i];
    if(!Array.isArray(d) || d.length!==2 || !token(d[0]) || !digest(d[1]) || (i>0 && deps[i-1][0]>=d[0])) throw Error('INVALID_DEPENDENCIES');
  }
  const payload=['CBC-AFFINE-BINDING-V1',vc.version,vc.theory,vc.id,vc.variables,vc.assumptions,vc.goal,context.semantic,context.compiler,context.checker,context.target,deps];
  return createHash('sha256').update(bytes(payload)).digest('hex');
}
export function verifyEnvelope(raw, expectedVC, expectedContext) {
  if (!Buffer.isBuffer(raw) || raw.length===0 || raw.length>65536) return invalid('BYTE_LIMIT');
  let expected, env;
  try {
    expected=bindingDigest(expectedVC,expectedContext);
    env=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw));
  } catch { return invalid('DECODE_OR_CONTEXT'); }
  if (!exact(env,['version','binding','evidence']) || env.version!==1 || !digest(env.binding)) return invalid('ENVELOPE');
  if(env.binding!==expected) return invalid('BINDING_MISMATCH');
  const result=checkVC(expectedVC,env.evidence);
  if(result.status==='INVALID') return result;
  const e=env.evidence;
  const evidence=e===null?null:e.kind==='counterexample'?{kind:e.kind,point:e.point}:{kind:e.kind,witness:e.witness,weights:e.weights};
  if(!raw.equals(bytes({version:1,binding:expected,evidence}))) return invalid('NONCANONICAL');
  return result;
}

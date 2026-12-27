import {readFileSync} from 'node:fs';
const registry = JSON.parse(readFileSync(new URL('../contracts/diagnostic-registry-v1.json',import.meta.url),'utf8'));
const phases = new Set(['parse','resolve','type','ownership','lifetime','effect','capability','internal','io']);
export function validateRegistry(value) {
  if (!value || value.schema !== 'atto.diagnostic-registry.v1' || value.status !== 'proposed' ||
      !Array.isArray(value.codes) || value.codes.length < 1 || value.codes.length > 1024) throw Error('INVALID_REGISTRY');
  const map=new Map();
  for(const e of value.codes){
    if(!e || Object.keys(e).length!==4 || !['code','domain','phase','sourceRejection'].every(k=>Object.hasOwn(e,k)) ||
       typeof e.code!=='string' || !/^ATTO-[ER]-[A-Z]+(?:-[A-Z]+)*$/.test(e.code) ||
       e.code.length>128 || map.has(e.code) || typeof e.sourceRejection!=='boolean' ||
       (e.domain==='compiler' ? (!e.code.startsWith('ATTO-E-') || !phases.has(e.phase) ||
         e.sourceRejection !== !['capability','internal','io'].includes(e.phase)) :
         e.domain==='runtime' ? (!e.code.startsWith('ATTO-R-') || e.phase!==null || e.sourceRejection) : true))
      throw Error('INVALID_REGISTRY_ENTRY');
    map.set(e.code,Object.freeze({...e}));
  }
  return map;
}
const codes=validateRegistry(registry);
export function lookupDiagnostic(code){return codes.get(code);}

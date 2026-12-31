import {createHash} from 'node:crypto';
import {normalize_ir} from './ir.mjs';

// Identity-bearing envelope for the existing graph projection.
// The extractor maps resolved source symbols to stable external ASCII IDs.
export function normalize_architecture(input) {
 const keys=['version','architecture_id','graph'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k))||input.version!==1)throw Error('invalid architecture envelope');
 const id=input.architecture_id;
 if(typeof id!=='string'||!/^[A-Za-z][A-Za-z0-9_.-]{0,127}$(?![\s\S])/.test(id))throw Error('invalid architecture identity');
 return {version:1,architecture_id:id,graph:normalize_ir(input.graph)};
}
export function canonical_architecture_bytes(input) {
 return Buffer.from(JSON.stringify(normalize_architecture(input)),'utf8');
}
export function architecture_fingerprint(input) {
 return createHash('sha256').update('atto-arch-envelope-v1\0','utf8').update(canonical_architecture_bytes(input)).digest('hex');
}

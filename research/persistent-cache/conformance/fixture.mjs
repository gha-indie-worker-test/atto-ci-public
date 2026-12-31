import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest('hex');
export function fixture(n=0){
 const identity=Buffer.from('6174746f2e696e6372656d656e74616c2e6465636c2d69642e7631000000000e776f726b73706163653a73686f704e000000086e65742e68747470000000000000000866756e6374696f6e0000000473656e640000000100000003696e74','hex');
 const artifact=Buffer.from('artifact-'+n+'-'+ 'x'.repeat(n));
 const expected={identity,compiler:hash('compiler'),target:hash('target'),inputs:hash('inputs'),artifact:hash(artifact)};
 const head=Buffer.alloc(8);head.writeUInt32BE(identity.length);head.writeUInt32BE(artifact.length,4);
 const record=Buffer.concat([Buffer.from('ATTO-CACHE-V1\0'),head,...['compiler','target','inputs'].map(k=>Buffer.from(expected[k],'hex')),identity,artifact]);
 return {expected,artifact,record};
}

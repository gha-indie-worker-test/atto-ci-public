import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const verify=(r,n,blob)=>{if(r.schema!=="atto.functional-tuple.cross-backend.v1"||r.corpus_blob!=="d9c3aa4bdb6df10b0a97d384fc5a0d9e7ab09aec"||r.corpus_blob!==n.compiler.corpus_blob||r.backends.net.receipt_blob!==blob||r.backends.net.head!==n.compiler.head||r.backends.net.tree!==n.compiler.tree||r.backends.net.job_id!==n.workflow.job_id||n.workflow.scope_conclusion!=="success")throw Error("native identity");if(r.backends.js.head!=="29161f1cc5587a0d964bfb016232654d548e943a"||r.backends.js.tree!=="9012b1e9f0d418177a9a873665da78d6e1f26245"||r.backends.js.job_id!==152601160247||r.backends.js.normal_tests!==30||r.backends.js.jitless_tests!==30||r.backends.js.failures!==0||r.backends.js.skips!==0)throw Error("JS evidence");if(JSON.stringify(r.case_counts)!==JSON.stringify(n.totals)||Object.values(r.case_counts).reduce((a,b)=>a+b,0)!==23||r.backends.js.cases!==23||r.backends.net.cases!==23||r.other_backends!=="NOT_EXECUTED_ON_THIS_EXACT_CORPUS"||Object.keys(r.backends).sort().join(",")!=="js,net")throw Error("scope")};
const r=JSON.parse(readFileSync(new URL('../contracts/receipts/functional-tuple-js-net-shared-v1.json',import.meta.url),'utf8'));
const bytes=readFileSync(new URL('../contracts/receipts/functional-tuple-net-native-2afe8fa.json',import.meta.url));
const n=JSON.parse(bytes);
const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
verify(r,n,blob);
const mutants=[r=>r.corpus_blob="0".repeat(40),r=>r.backends.js.skips=1,r=>r.backends.net.receipt_blob="0".repeat(40),r=>r.backends.js.cases=46,r=>r.backends.java={cases:23},r=>r.backends.js.jitless_tests=0];
for(const m of mutants){const v=JSON.parse(JSON.stringify(r));m(v);let denied=false;try{verify(v,n,blob)}catch{denied=true}if(!denied)throw Error('mutation accepted')}
console.log('Exact shared tuple parity receipt validated; six negative controls rejected');

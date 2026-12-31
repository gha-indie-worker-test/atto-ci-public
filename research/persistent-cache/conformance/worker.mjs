import {quotaPublish,quotaLoad,usage} from './quota-store.mjs';
import {fixture} from './fixture.mjs';
const [root,op,n,budget,killAt]=process.argv.slice(2);const f=fixture(Number(n));
if(op==='put')console.log(JSON.stringify(quotaPublish(root,f.record,f.expected,Number(budget),stage=>{if(stage===killAt)process.kill(process.pid,'SIGKILL');})));
else if(op==='get')console.log(JSON.stringify(quotaLoad(root,f.expected)?.toString('hex')??null));
else if(op==='usage')console.log(usage(root));
else throw Error('unknown operation');

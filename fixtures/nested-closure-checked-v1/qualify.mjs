import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {nestedCases,sourceFor,qualifyJs} from './corpus.mjs';
const [mode,compiler,...extra]=process.argv.slice(2);
if(extra.length||!['inventory','js'].includes(mode)||(mode==='js')!==Boolean(compiler))
  throw Error('usage: node qualify.mjs inventory | js /path/to/src/compiler.mjs');
if(mode==='inventory'){
 const rows=nestedCases();
 const ids=new Set(rows.map(r=>r.id));
 let generated=0,values=0,traps=0;
 for(const row of rows){
   if(row.expected.outcome==='value')values++;else if(row.expected.outcome==='trap')traps++;else throw Error('invalid outcome');
   for(const profile of ['factory','direct-angle','direct-bullet']){
     const source=sourceFor(row,profile);
     if([...source.matchAll(/\bf\(/g)].length!==row.depth||!source.endsWith(';}'))throw Error('invalid generated shape '+row.id);
     generated++;
   }
 }
 if(rows.length!==1452||ids.size!==1452||values!==811||traps!==641||generated!==4356)throw Error('matrix inventory mismatch');
 console.log(JSON.stringify({mode:'inventory',cases:rows.length,values,traps,generated,guestExecution:false}));
}else{
 const {compile}=await import(pathToFileURL(resolve(compiler)).href);
 const receipt=await qualifyJs(compile,async code=>{
   const guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(code));
   return guest.main;
 });
 console.log(JSON.stringify({mode:'js',...receipt}));
}

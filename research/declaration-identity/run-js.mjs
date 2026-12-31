import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {canonicalDeclarationId:encode}=await import(pathToFileURL(resolve(process.argv[2])));
const dec=x=>Buffer.from(x,'base64').toString('utf16le');
const seq=x=>x==='-'?[]:x.split(',').map(dec);
for(const line of readFileSync(process.argv[3],'utf8').trimEnd().split('\n')){
 const [label,expected,pkg,sk,sc,en,k,n,ov]=line.split('\t');
 let actual;try{actual=Buffer.from(encode({packageInstance:dec(pkg),scopeKind:dec(sk),scope:dec(sc),enclosing:seq(en),kind:dec(k),name:dec(n),overload:seq(ov)})).toString('hex');}catch(e){if(!(e instanceof TypeError))throw e;actual='ERR';}
 if((actual==='ERR'?'ERR':'OK')!==expected)throw Error(label+' unexpected acceptance '+actual);
 console.log(label+'\t'+actual);
}

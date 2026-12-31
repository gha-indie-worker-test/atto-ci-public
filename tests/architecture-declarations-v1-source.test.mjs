import {readFileSync} from 'node:fs';
const root=new URL('../fixtures/architecture-declarations-v1/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
function validate_sources(m,read) {
 if(m.status!=="CANDIDATE_NOT_EXECUTED"||m.backend_status!=="NOT_EXECUTED"||m.fixtures.length!==8||new Set(m.fixtures.map(f=>f.id)).size!==8)throw Error("manifest status or count");
 const sources=new Map();
 for(const f of m.fixtures){if(f.path!==f.id+".atto"||!["ACCEPT","ACCEPT_DISTINCT_IR","REJECT_DUPLICATE","REJECT_UNRESOLVED","REJECT_SYNTAX"].includes(f.expect)||read(f.path)!==f.expected_source)throw Error("fixture mismatch");sources.set(f.id,f.expected_source)}
 if(sources.get("alias-long").replace("define architecture","define arch")!==sources.get("alias-short")||sources.get("alias-short")===sources.get("alias-distinct"))throw Error("alias controls");
 return sources.size;
}
console.log('Candidate sources verified:',validate_sources(manifest,path=>readFileSync(new URL(path,root),'utf8')));

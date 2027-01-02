// Generate a per-operation guest using unchanged backend-owned Atto functions.
// This is a source generator, not an execution receipt.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
function git(args){
 const p=spawnSync('git',args,{encoding:'utf8',timeout:10000,maxBuffer:65536});
 assert.ifError(p.error);assert.equal(p.status,0,p.stderr);return p.stdout.trim();
}
assert.equal(git(['rev-parse','HEAD']),process.env.EXPECTED_HEAD);
const policy='stdlib/core/perf_policy.atto';
const src=readFileSync(policy,'utf8');
const blob=git(['rev-parse','HEAD:'+policy]);
assert.equal(git(['hash-object',policy]),blob);
const declared=src.replace(/^[\s\S]*?define module perf_policy as\s*/,'').replace(/\s*end\s*$/,'');
assert.notEqual(declared,src);
const funcs=new Map([...declared.matchAll(/^[ \t]*pub fnc ([a-z_]+)\([^\n]*\{\n[\s\S]*?^[ \t]*\}/gm)].map(m=>[m[1],m[0]]));
assert.equal(funcs.size,5);
const MAX='9223372036854775807', MIN='(-9223372036854775807 - 1)';
// Numeric boundary corpus: atto-profiler.rs conformance/perf_policy_vectors.tsv
// Canonical corpus blob e9d2de3d6cd75bd3ead08c4b3e29c99b0bcc34b7; independently owned backend driver.
const cases={
 perf_should_sample:[
  ["0, 1",true],
  ["0, 65536",true],
  ["1, 65536",false],
  ["42, 7",true],
  ["43, 7",false],
  ["9223372036854775807, 1",true],
  ["9223372036854775807, 2",false],
  ["9223372036854775806, 2",true],
  ["9223372036854775807, 65536",false],
  ["9223372036854710272, 65536",true],
  ["(-9223372036854775807 - 1), 1",false],
  ["-1, 7",false],
  ["0, 0",false],
  ["42, -1",false],
  ["65536, 65537",false],
  ["1, 9223372036854775807",false],
  ["65535, 65536",false],
  ["65536, 65536",true],
  ["65537, 65536",false],
  ["9223372036854775807, 3",false]
 ],
 perf_valid_probe:[
  ["0",false],
  ["1",true],
  ["29",true],
  ["2147483647",true],
  ["2147483648",false],
  ["-1",false],
  ["9223372036854775807",false],
  ["(-9223372036854775807 - 1)",false]
 ],
 perf_duration_ns:[
  ["0, 42","0"],
  ["1, 1","0"],
  ["40, 42","2"],
  ["42, 40","0"],
  ["1, 9223372036854775807","9223372036854775806"],
  ["(-9223372036854775807 - 1), 9223372036854775807","0"],
  ["9223372036854775806, 9223372036854775807","1"],
  ["9223372036854775807, 9223372036854775807","0"]
 ],
 perf_can_record:[
  ["false, 0, 1",false],
  ["true, -1, 1",false],
  ["true, 0, 1",true],
  ["true, 1, 1",false],
  ["true, 65535, 65536",true],
  ["true, 65536, 65536",false],
  ["true, 0, 0",false],
  ["true, 0, 65537",false],
  ["true, 9223372036854775807, 65536",false],
  ["true, 0, (-9223372036854775807 - 1)",false]
 ],
 perf_next_dropped:[
  ["-1","0"],
  ["0","1"],
  ["2147483646","2147483647"],
  ["2147483647","2147483647"],
  ["9223372036854775807","2147483647"],
  ["(-9223372036854775807 - 1)","0"],
  ["2147483648","2147483647"]
 ]
};
assert.equal(Object.values(cases).flat().length,53);
 // Fail closed on duplicated, omitted or modified rows, even if the total stays 53.
 const operation={perf_should_sample:'sample',perf_valid_probe:'probe',perf_duration_ns:'duration',perf_can_record:'admit',perf_next_dropped:'drop'};
 const canonicalRows=Object.entries(cases).flatMap(([name,rows])=>rows.map(([args,want])=>
   operation[name]+'|'+args.replaceAll('(-9223372036854775807 - 1)','-9223372036854775808').replaceAll(' ','')+'|'+String(want)));
 assert.equal(new Set(canonicalRows).size,53,'duplicate canonical policy vector');
 assert.equal(sha(canonicalRows.sort().join('\n')+'\n'),
   'ffdd3332e72c6b66d9acf15f1889c1366703c417c457b1630734645247f9b2b8',
   'canonical profiler policy inventory drift');

const [name,path]=process.argv.slice(2);
assert.ok(Object.hasOwn(cases,name)&&path,'known policy group and fresh output required');
const rows=cases[name],body=funcs.get(name);
assert.ok(body);
const lines=rows.map(([args,want],i)=>{
 const call=name+'('+args+')';
 const bad=typeof want==='boolean'?(want?'!'+call:call):call+' != '+want;
 return '  if '+bad+' then return '+(100+i)+'; fi';
});
const guest=body+'\npub fnc main(): int {\n'+lines.join('\n')+'\n  return 42;\n}\n';
writeFileSync(path,guest,{flag:'wx'});
console.log(JSON.stringify({kind:'generated_only',name,vectors:rows.length,policy_blob:blob,guest_source_sha256:sha(guest)}));

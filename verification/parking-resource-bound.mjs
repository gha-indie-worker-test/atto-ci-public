// Execute unmodified production source plus temporary measured and mutated copies.
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url));
const source=readFileSync(join(here,'../compiler/Ores.Net.Compiler.Core/RuntimeParkingEffects.cs'),'utf8');
function once(s,a,b) {
  if (s.split(a).length!==2) throw new Error('instrumentation anchor changed: '+a);
  return s.replace(a,b);
}
function instrument(namespace,mutant) {
  let s=once(source,'namespace Ores.Net.Compiler;', 'namespace '+namespace+';');
  s=once(s,'RuntimeParkingEffects[] Infer(Callable[] nodes)', '(RuntimeParkingEffects[] Rows, int[] Visits, int Scans) Infer(Callable[] nodes)');
  s=once(s,'while (work.Count != 0)', 'var visits = new int[rows.Length];\n        int scans = 0;\n        while (work.Count != 0)');
  s=once(s,'int callee = work.Dequeue(); queued[callee] = false;', 'int callee = work.Dequeue(); queued[callee] = false;\n            if (++visits[callee] > 4) throw new InvalidOperationException("visit bound exceeded");');
  s=once(s,'foreach (int caller in reverse[callee])\n            {','foreach (int caller in reverse[callee])\n            {\n                if (++scans > 4 * edges) throw new InvalidOperationException("scan bound exceeded");');
  s=once(s,'return rows;', 'return (rows, visits, scans);');
  if (mutant) s=once(s,'else reverse[target.Value].Add(i);', 'else { for (int repeat=0; repeat<5; repeat++) reverse[target.Value].Add(i); }');
  return s;
}
const tmp=mkdtempSync(join(tmpdir(),'atto-parking-bound-'));
try {
  writeFileSync(join(tmp,'Actual.cs'),source);
  writeFileSync(join(tmp,'Measured.cs'),instrument('Atto.Verification.Measured',false));
  writeFileSync(join(tmp,'Mutant.cs'),instrument('Atto.Verification.Mutant',true));
  writeFileSync(join(tmp,'Program.cs'),readFileSync(join(here,'ParkingResourceBoundProbe.cs')));
  writeFileSync(join(tmp,'Probe.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>');
  for (const cfg of ['Debug','Release']) {
    const p=spawnSync('dotnet',['run','--project',join(tmp,'Probe.csproj'),'-c',cfg],{encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
    process.stdout.write(p.stdout??''); process.stderr.write(p.stderr??'');
    if(p.error||p.status!==0) throw new Error('dotnet '+cfg+' failed: '+(p.error??p.status));
    const marks=(p.stdout??'').split(/\r?\n/).filter(l=>/^NET_PARKING_RESOURCE_PASS graphs=266244 rows=801792 scans=\d+ max_scans=\d+ max_visits=4 mutations=1$/.test(l));
    if(marks.length!==1) throw new Error('missing or ambiguous qualification marker '+cfg);
  }
} finally { rmSync(tmp,{recursive:true,force:true}); }

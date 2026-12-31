// ATTO_JAVA=/absolute/path/to/launcher node tests/cbc-java-guest-v1.mjs
// Use a trusted launcher for dev.oreslang.launcher.OresMain. It must forward
// arguments and the process exit unchanged. Scope: pinned scalar guests only.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {compare,targets} from './cbc-progressive-v1.mjs';

export function observe(request,launch) {
  const {source,sha256,mode} = request;
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  if (mode !== 'guest' || hash(source) !== sha256) throw Error('invalid input');
  const root = mkdtempSync(join(tmpdir(),'atto-cbc-'));
  try {
    const file = join(root,'guest.atto');
    writeFileSync(file,source,{flag:'wx'});
    function run(args) {
      const r = launch(['--strict-atto-standalone',...args,file],root);
      if (r.error || r.signal || !Number.isInteger(r.status) || r.stdout !== '')
        throw Error('abnormal launcher result or unexpected output');
      if (hash(readFileSync(file)) !== sha256) throw Error('changed source');
      return r;
    }
    const check = run(['--check']);
    if (readdirSync(root).length !== 1) throw Error('unexpected check output');
    if (check.status !== 0) {
      // OwnershipChecker.error(E_INIT, ...) for direct dispatch on construction
      // self. Bind this exact native reason to this fixture.
      const dispatch = /^(?:[^\r\n]*[/\\])?guest\.atto:\d+:\d+: error: Atto ownership error: E_INIT: constructor cannot invoke methods on partially initialized self$/;
      if (check.status === 1 && dispatch.test(check.stderr.trim()) &&
          sha256 === targets().find(row => row.id === 'inline_method_before_publication').request.sha256)
        return {sha256,kind:'reject',phase:'semantic',diagnostic:'E_OWNERSHIP',artifact:false};
      const match = /^(?:[^\r\n]*[/\\])?guest\.atto:\d+:\d+: error: (E_INIT(?:_ONCE|_READ|_FLOW)?|E_IMMUTABLE|E_OWNERSHIP)\b[^\r\n]*$/.exec(check.stderr.trim());
      if (check.status !== 1 || !match) throw Error('unclassified diagnostic: '+check.stderr.slice(0,300));
      return {sha256,kind:'reject',phase:'semantic',diagnostic:match[1],artifact:false};
    }
    if (check.stderr !== '') throw Error('unexpected check diagnostics');
    const guest = run([]);
    if (guest.stderr !== '') throw Error('unexpected guest diagnostics');
    return {sha256,kind:'value',value:guest.status};
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const launcher = process.env.ATTO_JAVA;
  for (const {id,group,request,observation} of targets()) {
    if (request.mode !== 'guest') continue;
    const report = {group,id,sha256:request.sha256,status:'NOT_EXECUTED'};
    if (launcher && isAbsolute(launcher)) {
      try {
        report.observed = observe(request,(args,cwd) => spawnSync(launcher,args,{
          cwd,encoding:'utf8',timeout:30000,killSignal:'SIGKILL'
        }));
        report.status = compare({request,observation},{status:0,stdout:JSON.stringify(report.observed)})
          ? 'MATCH' : 'MISMATCH';
      } catch (e) {
        report.status = 'NO_VERDICT';
        report.error = String(e);
      }
    }
    if (report.status !== 'MATCH') process.exitCode = 1;
    console.log(JSON.stringify(report));
  }
}

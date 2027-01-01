// Replays the shell steps of atto-source.rs workflow jobs, one after another, in one checkout.
import {readFileSync,writeFileSync,mkdirSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const [,,planFile,src,shard,shards,only]=process.argv; const sha=process.env.SRC_SHA;
let plan=JSON.parse(readFileSync(planFile,'utf8')); if(only)plan=plan.filter(j=>new RegExp(only).test(j.wf));
plan=plan.filter((_,i)=>i%Number(shards)===Number(shard));
const sh=(cmd,o={})=>spawnSync('bash',['-c',cmd],{encoding:'utf8',maxBuffer:1<<26,...o});
const node22=(()=>{try{const d='/opt/hostedtoolcache/node/';const v=readdirSync(d).filter(x=>x.startsWith('22.')).sort().pop();return v&&d+v+'/x64/bin'}catch{return null}})();
const T0=Date.now(); const BUDGET=Number(process.env.BUDGET_MIN||100)*60000; const results=[];
function expr(s,ctx){return String(s).replace(/\$\{\{\s*(.*?)\s*\}\}/g,(_,e)=>{
  if(/^github\.event\.pull_request\.head\.sha( \|\| github\.sha)?$/.test(e)||e==='github.sha')return sha;
  if(/repo\.id == github\.repository_id$/.test(e))return 'true';
  if(/repo\.id$|repository_id$/.test(e))return '1'; if(/full_name( \|\| github\.repository)?$|^github\.repository$/.test(e))return 'atto-lang/atto-source.rs';
  if(e==='runner.temp')return ctx.temp; let m=e.match(/^matrix\.([\w-]+)$/); if(m)return ctx.matrix[m[1]]??'';
  if(e==='github.run_id')return process.env.GITHUB_RUN_ID; if(e==='github.run_attempt')return '1'; if(e==='env.EXPECTED_HEAD')return sha; if(e==='github.token')return process.env.GH_TOKEN||'';
  if(/pull_request\.number/.test(e))return '1'; ctx.unknown.push(e); return ''})}
function cond(c,ctx,failed){ if(c===undefined)return !failed; c=String(c).replace(/^\$\{\{\s*|\s*\}\}$/g,'');
  const m=c.match(/^matrix\.([\w-]+) == '([^']*)'$/); if(m)return !failed&&String(ctx.matrix[m[1]])===m[2];
  if(/always\(\)|cancelled\(\)/.test(c))return true; if(/failure\(\)/.test(c))return failed; return !failed }
for(const j of plan){
  const id=j.wf+' / '+j.job+(Object.keys(j.matrix).length?' '+JSON.stringify(j.matrix):'');
  if(Date.now()-T0>BUDGET){results.push({id,result:'NOT_RUN',why:'time budget'});continue}
  const t=Date.now(), temp='/tmp/rt'; rmSync(temp,{recursive:true,force:true}); mkdirSync(temp+'/ctl',{recursive:true});
  if(Number(sh("df --output=avail -BG / | tail -1 | tr -dc 0-9").stdout)<9)sh(`rm -rf ${src}/target ${src}/native/target; find ${src} -name target -type d -prune -exec rm -rf {} +`);
  const r=sh(`rustup default stable >/dev/null 2>&1; cd ${src} && git checkout -qf ${sha} && git clean -ffdxq -e target`); if(r.status)console.log('reset: '+r.stderr);
  const ctx={matrix:j.matrix,temp,unknown:[]}; let env={...process.env,CI:'true',GITHUB_WORKSPACE:src,GITHUB_SHA:sha,GITHUB_EVENT_NAME:'pull_request',GITHUB_REPOSITORY:'atto-lang/atto-source.rs',RUNNER_TEMP:temp,CARGO_TERM_COLOR:'never'}; delete env.GH_TOKEN; delete env.SRC_SHA;
  for(const [k,v] of Object.entries(j.env||{}))env[k]=expr(v,ctx);
  let failed=null,n=0;
  for(const s of j.steps){ n++; if(!cond(s.if,ctx,!!failed))continue; const label=s.name||s.run?.split('\n')[0].slice(0,90)||s.uses; let body=s.run,wd=src;
    if(s.uses){ const a=s.uses.replace(/@.*/,''),w=s.with||{};
      if(a==='actions/checkout'){ if(!w.path){ if(String(w['fetch-depth'])==='0')sh(`cd ${src} && git fetch -q --unshallow origin 2>/dev/null; git fetch -q origin main:refs/remotes/origin/main`); continue }
        const repo=w.repository?expr(w.repository,ctx):'atto-lang/atto-source.rs',ref=w.ref?expr(w.ref,ctx):'HEAD'; body=`git init -q "${w.path}" && cd "${w.path}" && git fetch -q --depth 1 https://github.com/${repo}.git ${ref} && git checkout -q FETCH_HEAD`; }
      else if(a==='actions/setup-node'){ if(node22)env.PATH=node22+':'+env.PATH; continue }
      else if(a==='dtolnay/rust-toolchain'){ const tc=w.toolchain||(s.uses.match(/@([\d.]+|stable|nightly)$/)||[])[1]||'stable'; body=`rustup toolchain install ${tc} --profile minimal ${w.components?'-c '+String(w.components).replace(/\s/g,''):''} ${w.targets?'-t '+String(w.targets).replace(/\s/g,''):''} && rustup default ${tc}` }
      else continue }
    if(s.wd||j.wd)wd=src+'/'+(s.wd||j.wd);
    const c=temp+'/ctl/'; for(const f of ['env','path','out','sum'])writeFileSync(c+f,'');
    const e={...env,GITHUB_ENV:c+'env',GITHUB_PATH:c+'path',GITHUB_OUTPUT:c+'out',GITHUB_STEP_SUMMARY:c+'sum'}; for(const [k,v] of Object.entries(s.env||{}))e[k]=expr(v,ctx);
    writeFileSync(c+'s.sh',expr(body,ctx)); const pf=(s.shell||j.shell)==='bash';
    const limit=Math.min(Number(j.timeout)||20,20)*60;
    const p=sh(`timeout -k 10 ${limit} bash --noprofile --norc -e${pf?'o pipefail':''} ${c}s.sh > ${c}log 2>&1`,{cwd:wd,env:e});
    for(const l of readFileSync(c+'env','utf8').split('\n')){const m=l.match(/^(\w+)=(.*)$/);if(m)env[m[1]]=m[2]}
    for(const l of readFileSync(c+'path','utf8').split('\n'))if(l)env.PATH=l+':'+env.PATH;
    if(p.status!==0&&!s.coe&&!failed){failed={step:label,code:p.status,log:sh(`tail -c 6000 ${c}log | tail -45`).stdout}}
  }
  const secs=Math.round((Date.now()-t)/1000); results.push({id,result:failed?'FAIL':'PASS',step:failed?.step,code:failed?.code,secs,unknown:ctx.unknown.length?ctx.unknown:undefined});
  console.log(`${failed?'FAIL':'PASS'} ${secs}s ${id}${failed?' :: '+failed.step+' (exit '+failed.code+')':''}`); if(failed)console.log('<<<LOG '+id+'\n'+failed.log+'\n>>>');
}
console.log('SUMMARY pass='+results.filter(r=>r.result==='PASS').length+' fail='+results.filter(r=>r.result==='FAIL').length+' notrun='+results.filter(r=>r.result==='NOT_RUN').length);
for(const r of results)console.log('RESULT '+JSON.stringify(r));

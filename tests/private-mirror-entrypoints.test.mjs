import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {resolve, join, relative} from "node:path";
import {fileURLToPath} from "node:url";

// Source-local, source-free static security audit. It does not authorize
// private transfers or replace exact-head executed CI and independent review.
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const extensions = /\.(?:js|mjs|cjs|ts|tsx|py|sh|bash|zsh|ps1|yml|yaml)$/i;
const requiredScanRoots = ["bin","tools","scripts","lib","src",".github/workflows"];
const optionalScanRoots = [".github/actions"];
const DISABLED = "PRIVATE_SOURCE_PUBLISH_DISABLED_PENDING_PROTECTED_MAIN_APPROVAL";
const disabledEntrypoints = new Map([
  ["bin/require-private-mirror.mjs", "requirePrivateMirror"],
  ["bin/private-mirror-publish.mjs", "publishPrivateMirror"]
]);

function sourceFiles(dir, result=[]) {
  for(const entry of readdirSync(dir,{withFileTypes:true})) {
    if(entry.isSymbolicLink()) throw Error("unreviewed executable symlink in CI audit");
    const full=join(dir,entry.name);
    if(entry.isDirectory()) sourceFiles(full,result);
    else if(entry.isFile()&&extensions.test(entry.name)) result.push(full);
  }
  return result;
}

function suspiciousWrites(src) {
  // Git-object endpoint clauses only flag writes: a GET-only read of
  // /git/commits or /git/trees is observation, not a source-copy surface.
  // A write verb counts only in method position (method: "POST",
  // --method POST), never in prose or comments mentioning the verbs.
  const writeVerb=/\bmethod\s*[:=]\s*["'](?:POST|PATCH|PUT|DELETE)["']|\b--method\s+(?:POST|PATCH|PUT|DELETE)\b/i.test(src);
  return /\bgit\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+\s+)*push\b/i.test(src) ||
    /\b(?:execFileSync|execFile|spawnSync|spawn)\s*\(\s*["']git["']\s*,\s*\[\s*["']push["']/i.test(src) ||
    /\bgh\s+api\b/i.test(src) ||
    (writeVerb && /\/git\/(?:blobs|trees|commits|refs)\b/i.test(src)) ||
    (writeVerb && /api\.github\.com|github\.com\/[^\s]+\.git/.test(src));
}

function lockedExport(src,name) {
  const sig=new RegExp("export\\s+async\\s+function\\s+"+name+
    "\\s*\\(\\s*_untrustedOptions\\s*\\)\\s*\\{");
  const match=sig.exec(src);
  assert.ok(match,"required exported deny-only function absent: "+name);
  const body=src.slice(match.index+match[0].length);
  const first=body.replace(/^\s*(?:\/\/[^\n]*\n\s*)*/,"");
  assert.ok(first.startsWith('throw Error("'+DISABLED+'");'),
    name+" must deny as its FIRST executable statement");
}

function audit(path,src) {
  if(disabledEntrypoints.has(path)) lockedExport(src,disabledEntrypoints.get(path));
  // No module gets an exception, even a previously approved publisher.
  assert.equal(suspiciousWrites(src),false,
    "unreviewed direct GitHub source-copy/write entrypoint: "+path);
}

test("all executable surfaces have zero direct Git object publishers",()=>{
  let visited=0,disabled=0;
  const scanned=new Set();
  for(const subdir of [...requiredScanRoots,...optionalScanRoots]) {
    const dir=join(root,subdir);
    if (!existsSync(dir)) {
      assert.ok(optionalScanRoots.includes(subdir),
        "required executable source directory missing: "+subdir);
      continue;
    }
    for(const file of sourceFiles(dir)) {
      const path=relative(root,file).replaceAll("\\","/");
      audit(path,readFileSync(file,"utf8"));
      scanned.add(path);
      if(disabledEntrypoints.has(path)) disabled++;
      visited++;
    }
  }
  for(const path of [
    "scripts/verify-actor-hop-exact-tree.sh",
    "scripts/validate-recovered-work-items.py",
    "lib/guest-aot-evidence-v1.mjs",
    "src/carrier-tree-triage.mjs"
  ]) assert.ok(scanned.has(path),"executable audit silently omitted "+path);
  assert.equal(disabled,2,"both legacy publisher surfaces must be scanned");
  assert.ok(visited>=65,"executable surface enumeration unexpectedly shrunk");
});

test("any direct Git push or Git-object API write fails, regardless of filename",()=>{
  for(const code of [
    "git push --force origin HEAD",
    "git -C /tmp/checkout push origin HEAD",
    "git -c core.hooksPath=/tmp/hooks push origin HEAD",
    "git --git-dir /tmp/a.git push origin main",
    "git --work-tree /tmp/private -C /tmp/private push origin main",
    "spawn('git',['push','origin','main'])",
    "spawnSync('git',['push','upstream','HEAD'])",
    "execFileSync('git',['push','origin','HEAD'])",
    "gh api repos/other/repo/git/refs --method POST",
    'fetch("https://api.github.com/repos/a/b/git/blobs",{method:"POST"})',
    'const endpoint="/git/trees"; transfer(endpoint,{method:"POST"});',
    'const endpoint="/git/commits"; fetch(endpoint,{method:"POST"})'
  ]) {
    assert.throws(()=>audit("tools/unreviewed-transfer.mjs",code),
      /unreviewed direct GitHub/);
  }
  // GET-only reads of Git-object endpoints are observation, not publishing.
  for(const code of [
    'const r=await fetch(base+"/git/commits/"+sha,{method:"GET"});',
    'const t=await get(base+"/git/trees/"+tree+"?recursive=1");',
    'request(`/git/commits/${receipt.headSha}`)'
  ]) {
    assert.doesNotThrow(()=>audit("bin/verify-scoped-local-github.mjs",code),
      "GET-only Git-object read must not be flagged: "+code);
  }
});

test("old publisher's name no longer grants a Git-write exemption",()=>{
  const disabledSource=readFileSync(new URL("../bin/private-mirror-publish.mjs",import.meta.url),"utf8");
  audit("bin/private-mirror-publish.mjs",disabledSource);
  assert.throws(()=>audit("bin/private-mirror-publish.mjs",
    disabledSource+'\nfetch("https://api.github.com/repos/a/b/git/blobs",{method:"POST"});'),
    /unreviewed direct GitHub/);
});

test("both public module APIs must reject before any executable logic",()=>{
  for(const [path,name] of disabledEntrypoints) {
    const src=readFileSync(join(root,path),"utf8");
    lockedExport(src,name);
    assert.doesNotMatch(src,/\/git\/(?:blobs|trees|commits|refs)/,
      "retired Git object copy machinery must not reappear");
    assert.doesNotMatch(src,/https:\/\/api\.github\.com/,
      "retired private repository API requests must not reappear");
  }
});

test("an empty or moved denial no longer satisfies the control",()=>{
  for(const [path,name] of disabledEntrypoints) {
    const src=readFileSync(join(root,path),"utf8");
    assert.throws(()=>lockedExport(src.replace(
      'throw Error("'+DISABLED+'");',
      'return {status:"PRIVATE_MIRROR_APPROVED"};'
    ),name),/FIRST executable statement/);
    assert.throws(()=>lockedExport(src.replace(
      'throw Error("'+DISABLED+'");',
      'const shouldNeverRun = true;\n  throw Error("'+DISABLED+'");'
    ),name),/FIRST executable statement/);
  }
});

test("deny-only publisher imports stay built-in-only",()=>{
  for(const path of disabledEntrypoints.keys()) {
    const source=readFileSync(join(root,path),"utf8");
    const imports=source.match(/^import[^\n]*$/gm) ?? [];
    assert.deepEqual(imports,['import {pathToFileURL} from "node:url";'],
      "new imports can run before the lockdown");
    assert.doesNotMatch(source,/\b(?:require\s*\(|import\s*\(|import\s*["']|export\s+[^\n]*\sfrom\s*["'])/,
      "dynamic/side-effect imports are prohibited");
  }
});

// A restricted, order-independent check of the incident workflow's event block.
// No permissive YAML fallback: unknown/duplicate events or PR filters fail.
function assertIncidentTriggers(workflow) {
  const matches=[...workflow.matchAll(/^on:\n((?:[ \t]+[^\n]*\n|\n)*)/gm)];
  assert.equal(matches.length,1,"one incident trigger block required");
  const events=new Map();
  let current;
  for(const line of matches[0][1].split("\n")) {
    if(/^\s*(?:#.*)?$/.test(line)) continue;
    const event=/^  ([a-z_]+):[ \t]*$/.exec(line);
    if(event) {
      current=event[1];
      assert.ok(!events.has(current),"duplicate incident event");
      events.set(current,[]);
    } else {
      assert.ok(current && /^    \S|^      \S/.test(line),"unexpected incident event syntax");
      events.get(current).push(line);
    }
  }
  assert.deepEqual(events.get("pull_request"),[],"every PR must trigger the gate without filters");
  assert.deepEqual(events.get("workflow_dispatch"),[],"manual incident gate required");
  for(const [event,config] of events) {
    if(event==="push") assert.deepEqual(config,["    branches:","      - main"]);
    else assert.ok(["pull_request","workflow_dispatch"].includes(event),"unexpected incident event");
  }
}

test("incident trigger audit accepts main push but rejects narrowed or missing PR gates",()=>{
  const valid="on:\n  pull_request:\n  push:\n    branches:\n      - main\n  workflow_dispatch:\npermissions:\n  contents: read\n";
  assertIncidentTriggers(valid);
  assertIncidentTriggers(valid.replace("  pull_request:\n","").replace("  workflow_dispatch:\n","  workflow_dispatch:\n  pull_request:\n"));
  for(const mutation of [
    valid.replace("  pull_request:\n","  pull_request:\n    branches:\n      - main\n"),
    valid.replace("  pull_request:\n","  pull_request:\n    paths-ignore:\n      - docs/**\n"),
    valid.replace("  pull_request:\n",""),
    valid.replace("  workflow_dispatch:\n",""),
    valid.replace("  pull_request:\n","  pull_request:\n  pull_request:\n"),
    valid.replace("  push:\n","  pull_request_target:\n  push:\n")
  ]) assert.throws(()=>assertIncidentTriggers(mutation));
});

test("the incident hold covers every PR and hard-fails external source before checkout",()=>{
  const workflow=readFileSync(join(root,".github/workflows/private-mirror-incident-hold.yml"),"utf8");
  assertIncidentTriggers(workflow);
  assert.doesNotMatch(workflow,/^\s+paths:\s*$/m,"path-filtered security gates can be bypassed");
  assert.doesNotMatch(workflow,/^\s+if:\s+github\.event_name/m,
    "cross-repository PRs must fail instead of being skipped");
  const gate=workflow.indexOf("- name: Reject cross-repository PR heads before checkout");
  const checkout=workflow.indexOf("uses: actions/checkout@");
  assert.ok(gate>=0 && checkout>gate,"deny before checkout");
  assert.match(workflow,/CROSS_REPOSITORY_SOURCE_CHECKOUT_FORBIDDEN/);
});

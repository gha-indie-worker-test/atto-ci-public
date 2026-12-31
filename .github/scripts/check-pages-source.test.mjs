import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  checkPagesConfiguration, verifyPagesConfiguration, verifyMainProtection, verifyActiveMainRules,
  PAGES_URL, MAIN_URL, RULES_URL
} from './check-pages-source.mjs';

const SHA = 'a'.repeat(40);
const approved = {build_type:'workflow',https_enforced:true,public:true};
const protectedMain = {name:'main',protected:true,commit:{sha:SHA}};
const activeRules = [
  {type:'pull_request',parameters:{
    required_approving_review_count:1,require_code_owner_review:true,
    dismiss_stale_reviews_on_push:true,require_last_push_approval:true,
    required_review_thread_resolution:true
  }},
  {type:'required_status_checks',parameters:{
    strict_required_status_checks_policy:true,
    required_status_checks:[{context:'verify-public-artifact',integration_id:15368}]
  }},
  {type:'non_fast_forward'},
  {type:'deletion'}
];
const mockFetch = ({page=approved,main=protectedMain,rules=activeRules,onCall=()=>{}}={}) =>
  async (url,init) => {
    onCall(url,init);
    if (url === PAGES_URL) return {ok:true,redirected:false,json:async()=>page};
    if (url === MAIN_URL) return {ok:true,redirected:false,json:async()=>main};
    if (url === RULES_URL) return {ok:true,redirected:false,json:async()=>rules};
    throw new Error('unexpected API endpoint: ' + url);
  };

test('Pages is eligible only when workflow source and HTTPS are enforced', () => {
  assert.equal(verifyPagesConfiguration(approved),true);
  for(const config of [
    null,{},[],{...approved,build_type:'legacy'}, {...approved,build_type:undefined},
    {...approved,https_enforced:false},{...approved,public:false},
    {...approved,public:'true'},{...approved,https_enforced:'true'}
  ]) assert.throws(()=>verifyPagesConfiguration(config),/Blocked|Missing/);
});

test('Protected main must match exact currently checked-out release SHA', () => {
  assert.equal(verifyMainProtection(protectedMain,SHA),true);
  for(const config of [
    null,{},[],{...protectedMain,protected:false},
    {...protectedMain,protected:'true'},
    {...protectedMain,name:'develop'},
    {...protectedMain,commit:null},
    {...protectedMain,commit:{sha:'b'.repeat(40)}}
  ]) assert.throws(()=>verifyMainProtection(config,SHA),/Blocked/);
  for(const expectedSha of [undefined,'','a'.repeat(39),'a'.repeat(41),'g'.repeat(40)])
    assert.throws(()=>verifyMainProtection(protectedMain,expectedSha),/Blocked/);
});

test('Read-only Pages and main checks use pinned GitHub endpoints and no redirects',async()=>{
  const calls=[];
  const result=await checkPagesConfiguration({token:'fake-test-token',expectedSha:SHA,
    fetchImpl:mockFetch({onCall:(url,init)=>{
      calls.push(url);
      assert.equal(init.headers.Authorization,'Bearer fake-test-token');
      assert.equal(init.redirect,'error');
      assert.equal(init.cache,'no-store');
      assert.ok(init.signal);
    }})
  });
  assert.deepEqual(calls,[PAGES_URL,MAIN_URL,RULES_URL]);
  assert.deepEqual(result,{build_type:'workflow',https_enforced:true,main_protected:true,main_rules_verified:true});
});

test('Absent credentials, legacy mode, and unprotected main block release', async()=>{
  await assert.rejects(checkPagesConfiguration({token:'',expectedSha:SHA}),/Missing/);
  let mainRequests=0;
  await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
    fetchImpl:mockFetch({page:{...approved,build_type:'legacy'},
      onCall:url=>{if(url===MAIN_URL)mainRequests++}})
  }),/Blocked/);
  assert.equal(mainRequests,0,'legacy Pages gate aborts before main check');
  for(const main of [{...protectedMain,protected:false},
    {...protectedMain,commit:{sha:'b'.repeat(40)}},
    {...protectedMain,protected:undefined}]) {
    await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
      fetchImpl:mockFetch({main})}),/Blocked/);
  }
});

test('Any HTTP error, redirects, malformed or thrown JSON blocks publication', async()=>{
  for(const url of [PAGES_URL,MAIN_URL,RULES_URL]) {
    for(const response of [
      {ok:false,status:403,redirected:false},
      {ok:false,status:404,redirected:false},
      {ok:false,status:302,redirected:false},
      {ok:true,redirected:true,json:async()=>approved},
      {ok:true,redirected:false,json:async()=>{throw new SyntaxError('invalid JSON')}}
    ]) {
      await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
        fetchImpl:async (candidate)=>{
          if(candidate===url) return response;
          return mockFetch()(candidate);
        }
      }),/unavailable|forbidden|invalid JSON/);
    }
  }
});

test('Malformed successful HTTP responses still fail closed', async()=>{
  for(const page of [null,[],{...approved,public:'true'}, {...approved,https_enforced:'true'}]) {
    await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
      fetchImpl:mockFetch({page})}),/Missing|Blocked/);
  }
  for(const main of [null,[],{}, {name:'main',protected:false,commit:{sha:SHA}}]) {
    await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
      fetchImpl:mockFetch({main})}),/Blocked/);
  }
});

test('Enforced rules require code-owner review, strict release CI, and protected history',()=>{
  assert.equal(verifyActiveMainRules(activeRules),true);
  const withRules = items => structuredClone(items);
  for(const bad of [null,[],{},'rules',true]) {
    assert.throws(()=>verifyActiveMainRules(bad),/Blocked/);
  }
  for(const key of ['require_code_owner_review','dismiss_stale_reviews_on_push',
    'require_last_push_approval','required_review_thread_resolution']) {
    const bad=withRules(activeRules);bad[0].parameters[key]=false;
    assert.throws(()=>verifyActiveMainRules(bad),/Blocked/);
  }
  for(const n of [0,-1,'1',null]) {
    const bad=withRules(activeRules);
    bad[0].parameters.required_approving_review_count=n;
    assert.throws(()=>verifyActiveMainRules(bad),/Blocked/);
  }
  for(const [index,change] of [
    [1,r=>{r.parameters.strict_required_status_checks_policy=false}],
    [1,r=>{r.parameters.required_status_checks=[]}],
    [1,r=>{r.parameters.required_status_checks=[{context:'unrelated-passing-test'}]}],
    [1,r=>{r.parameters.required_status_checks=[{context:'verify-public-artifact'}]}],
    [1,r=>{r.parameters.required_status_checks=[{context:'verify-public-artifact',integration_id:0}]}],
    [1,r=>{r.parameters.required_status_checks=[{context:'verify-public-artifact',integration_id:15369}]}],
    [1,r=>{r.parameters.required_status_checks=[{context:'verify-public-artifact',integration_id:'15368'}]}],
    [2,r=>{r.type='other'}],
    [3,r=>{r.type='other'}]
  ]) {
    const bad=withRules(activeRules);change(bad[index]);
    assert.throws(()=>verifyActiveMainRules(bad),/Blocked/);
  }
  // A nominally protected branch with no actual review/CI guarantees fails.
  assert.throws(()=>verifyActiveMainRules([{type:'creation'}]),/Blocked/);
});

test('The real API must return all active rules; page truncation or denied rules fails closed', async()=>{
  for(const rules of [[],null,[{type:'pull_request',parameters:{required_approving_review_count:1}}]]) {
    await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
      fetchImpl:mockFetch({rules})}),/Blocked/);
  }
  await assert.rejects(checkPagesConfiguration({token:'x',expectedSha:SHA,
    fetchImpl:async (url,init)=>{
      if(url===RULES_URL) return {
        ok:true,redirected:false,
        headers:{get:name=>name==='link'?'<https://api.github.com/...page=2>; rel="next"':null},
        json:async()=>activeRules
      };
      return mockFetch()(url,init);
    }
  }),/incomplete/);
});

test('PR validation runs on every change to main without path filters',async()=>{
  const pr=await readFile(new URL('../workflows/pr-build-test-security.yml',import.meta.url),'utf8');
  assert.match(pr,/^  pull_request:\s*$/m);
  assert.match(pr,/^    branches: \[main\]\s*$/m);
  assert.doesNotMatch(pr,/^\s+paths(?:-ignore)?:/m);
  assert.match(pr,/^  build-test-security:/m);
});

test('CODEOWNERS covers the published artifact and release policy files',async()=>{
  const owners=await readFile(new URL('../CODEOWNERS',import.meta.url),'utf8');
  for(const entry of [
    '* @ORESoftware',
    '/.github/workflows/* @ORESoftware',
    '/.github/scripts/* @ORESoftware',
    '/play/public/* @ORESoftware'
  ]) assert.ok(owners.includes(entry), 'missing codeowner declaration '+entry);
  assert.match(owners,/[Ee]nforcement requires repository branch rules/);
});

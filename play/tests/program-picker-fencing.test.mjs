import test from 'node:test';
import assert from 'node:assert/strict';
import { installProgramPicker, deferredEditorLibrarySession } from '../src/program-picker.js';
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve=yes; reject=no; });
  return {promise,resolve,reject};
}
function element(value='') {
  const e = new EventTarget();
  Object.assign(e,{value,hidden:false,textContent:'',replaceChildren(){},setSelectionRange(){}});
  return e;
}
function setup(t, loadSample) {
  const previous=globalThis.window;
  globalThis.window={localStorage:{getItem:()=>null,setItem(){}},confirm:()=>true};
  t.after(()=>{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;});
  const selector=element('hello'), editor=element(), status=element(), states=[];
  const nameInput=element(), saveButton=element(), deleteButton=element();
  const picker=installProgramPicker({selector,editor,status,loadSample,nameInput,
    saveButton,deleteButton,savedGroup:element(),onLoadingChange:v=>states.push(v)});
  return {picker,selector,editor,status,states,nameInput,saveButton,deleteButton,
    select(value){selector.value=value;selector.dispatchEvent(new Event('change'));},
    type(value){editor.value=value;editor.dispatchEvent(new Event('input'));}};
}
test('pending sample cannot replace a newer editor edit',async t=>{
  const d=deferred(), h=setup(t,n=>n==='fib'?d.promise:Promise.resolve('// hello'));
  await h.picker.initialize(); h.states.length=0;
  h.select('fib'); assert.deepEqual(h.states,[true]);
  h.type('// newer draft'); assert.equal(h.selector.value,'hello');
  d.resolve('// late sample'); await tick();
  assert.equal(h.editor.value,'// newer draft'); assert.deepEqual(h.states,[true,false]);
});
test('older failed sample cannot change the newer selection or status',async t=>{
  const d=deferred(),h=setup(t,n=>n==='fib'?d.promise:Promise.resolve('// '+n));
  await h.picker.initialize();
  h.select('fib'); h.select('classes'); await tick();
  const before=h.states.slice();
  d.reject(new Error('old fetch failed')); await tick();
  assert.equal(h.selector.value,'classes'); assert.equal(h.editor.value,'// classes');
  assert.equal(h.status.textContent,'Ready'); assert.deepEqual(h.states,before);
});
test('current load failure restores selection and clears gate',async t=>{
  const h=setup(t,n=>n==='fib'?Promise.reject(new Error('offline')):Promise.resolve('// '+n));
  await h.picker.initialize();h.states.length=0;
  h.select('fib');await tick();
  assert.equal(h.selector.value,'hello');assert.equal(h.editor.value,'// hello');
  assert.match(h.status.textContent,/offline/);assert.deepEqual(h.states,[true,false]);
});
test('interrupted bootstrap reports no loaded source for autorun',async t=>{
  const d=deferred(),h=setup(t,()=>d.promise);
  const init=h.picker.initialize(null,'hello');
  h.type('// user draft');d.resolve('// initial source');
  assert.equal(await init,false);assert.equal(h.editor.value,'// user draft');
  assert.deepEqual(h.states,[true,false]);
});

test('shared sources, including empty source, initialize as saveable custom drafts', async t=>{
  let fetches=0,writes=0,confirmations=0;
  const h=setup(t,async()=>{fetches++;return '// unwanted sample';});
  window.localStorage.setItem=()=>{writes++;};
  window.confirm=()=>{confirmations++;return false;};
  for(const value of ['', '\uFEFFpub fnc main(): int { return 0; }\n']){
    await h.picker.initialize(value,'hello');
    assert.equal(h.selector.value,'custom:new');
    assert.equal(h.editor.value,value);
    assert.equal(h.nameInput.hidden,false);
    assert.equal(h.saveButton.hidden,false);
    assert.equal(h.deleteButton.hidden,true);
    h.nameInput.value='Unsaved name';
    h.select('hello');
    await tick();
    assert.equal(h.selector.value,'custom:new');
    assert.equal(h.nameInput.value,'Unsaved name');
    assert.equal(h.editor.value,value);
  }
  assert.equal(confirmations,2);
  assert.equal(fetches,0);
  assert.equal(writes,0);
});

test('pending sample cannot discard a newer name-only edit',async t=>{
  const d=deferred(), h=setup(t,()=>d.promise);
  await h.picker.initialize(null,'custom:new');
  const source=h.editor.value;
  h.select('fib');
  assert.deepEqual(h.states,[true]);
  h.nameInput.value='Newer name';
  h.nameInput.dispatchEvent(new Event('input'));
  assert.equal(h.selector.value,'custom:new');
  d.resolve('// obsolete sample');await tick();
  assert.deepEqual(h.states,[true,false]);
  assert.equal(h.editor.value,source);
  assert.equal(h.nameInput.value,'Newer name');
});
test('missing saved program restores selection without altering draft',async t=>{
  const h=setup(t,()=>{throw Error('unexpected sample fetch');});
  await h.picker.initialize('source');
  h.select('saved:missing');await tick();
  assert.equal(h.selector.value,'custom:new');
  assert.equal(h.editor.value,'source');
  assert.match(h.status.textContent,/not found/);
});
test('new shared initialization clears an in-flight sample gate',async t=>{
  const d=deferred(), h=setup(t,()=>d.promise);
  const old=h.picker.initialize();
  await h.picker.initialize('');
  d.resolve('// obsolete');assert.equal(await old,false);
  assert.deepEqual(h.states,[true,false]);
  assert.equal(h.selector.value,'custom:new');
  assert.equal(h.editor.value,'');
});

test('deferred storage opens once, preserves captured revision and isolates notifications', async () => {
  const d=deferred(); let opens=0, closes=0, notify, commits=[];
  const session=deferredEditorLibrarySession(()=>{opens++;return d.promise;});
  const seen=[];
  session.subscribe(()=>{throw Error('advisory failure');});
  const remove=session.subscribe(s=>seen.push(s));
  assert.equal(opens,0);
  const operation={kind:'create',name:'original',source:'one'};
  const first=session.commit(operation,7);
  operation.name='changed';
  const second=session.refresh();
  await tick(); assert.equal(opens,1);
  d.resolve({subscribe(fn){notify=fn;return ()=>{notify=null;};},close(){closes++;},
    refresh:async()=>({revision:8,programs:[]}),
    commit:async(op,revision)=>{commits.push({op,revision});return {revision:8};}});
  await Promise.all([first,second]);
  assert.deepEqual(commits,[{op:{kind:'create',name:'original',source:'one'},revision:7}]);
  notify({revision:8,programs:[]});
  assert.equal(seen.length,1);remove();notify({revision:9,programs:[]});
  assert.equal(seen.length,1);
  session.close();session.close();assert.equal(closes,1);
  await assert.rejects(session.refresh(),/closed/);
});
test('failed transactional open never silently retries or falls back', async () => {
  let opens=0;
  const session=deferredEditorLibrarySession(async()=>{opens++;throw Error('authority mismatch');});
  await assert.rejects(session.refresh(),/authority mismatch/);
  await assert.rejects(session.commit({kind:'delete',name:'a'},1),/authority mismatch/);
  assert.equal(opens,1);session.close();
});
test('closing before deferred open completes retires late session without committing', async () => {
  const d=deferred();let closes=0,subscribes=0,commits=0;
  const session=deferredEditorLibrarySession(()=>d.promise);
  const pending=session.commit({kind:'delete',name:'a'},1);
  session.close();
  d.resolve({close(){closes++;},subscribe(){subscribes++;},commit(){commits++;}});
  await assert.rejects(pending,/closed/);
  assert.deepEqual([closes,subscribes,commits],[1,0,0]);
});

// Test the lab transformation against the real current HTML entrypoint.
test('source-only recovery lab rewrites the exact public module URL once', async () => {
  const {readFile}=await import('node:fs/promises');
  const {renderRecoveryLab}=await import('./recovery-lab-server.mjs');
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  const rendered=renderRecoveryLab(html);
  assert.equal((rendered.match(/src="\/play\/src\/recovery-lab\.js"/g)||[]).length,1);
  assert.ok(!rendered.includes('src="/play/src/app.js"'));
  assert.ok(rendered.includes('id="enable-recovery" disabled'));
  assert.equal((rendered.match(/id="recovery-status"/g)||[]).length,1);
  assert.equal((rendered.match(/id="recovery-lab-status"/g)||[]).length,1);
  assert.throws(()=>renderRecoveryLab(html.replace('/play/src/app.js','/unexpected.js')),/anchors changed/);
});

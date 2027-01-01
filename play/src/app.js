import { createWorkerTask } from './worker-task.js';
import { carrierSupported, createCarrierChannel } from './ores-carrier-channel.js';
import { installEditor } from './editor.js';
import { formatDiagnostic, formatWasm, compilerDiagnosticGuidance } from './ui.js';
import { installProgramPicker, deferredEditorLibrarySession } from './program-picker.js';
import { installExampleSearch } from './example-search.js';
import { STORAGE_AUTHORITY_KEY, STORAGE_KEY, MAX_STORAGE_CODE_UNITS } from './saved-programs.js';
import { mapFormatCaret } from './formatter-runtime.js';
// Verified language examples appear in the regular Examples picker group.
// Their preview/ source paths remain stable for the pinned compiler/source oracle.
const PREVIEW_EXAMPLES = new Set(["preview/binary-data","preview/bitwise","preview/pointers","preview/pipe-rpipe","preview/functional-pipelines","preview/channel-operators","preview/collections","preview/supervisor-boundaries","preview/nested-actors","preview/http-fs","preview/permissions","preview/actor-isolation","preview/annotations","preview/ownership","preview/typed-messages","preview/error-propagation","preview/pattern-collections","preview/concurrency","preview/boolean-operators","preview/generators","preview/async-iterators","preview/tasks-async","preview/match-values","preview/fib-match","preview/match-types-is","preview/use-using-with","preview/with-scoped-deadlines","preview/with-refined-integers","preview/with-refined-strings","preview/where-generic-future","preview/where-type-bounds","preview/modules","preview/namespaces","preview/contract-class-struct","preview/contract-actor","preview/contract-module","preview/contract-static-class","preview/contract-namespace","preview/actor-receiver-methods","preview/stdio-channels","preview/traits-interfaces","preview/diamond-inheritance","preview/diamond-override-annotation","preview/classes-deferred-final","preview/data-shapes","preview/effects","preview/lexical-scope-pure","preview/suspends","preview/nio-reactor","preview/mutex-locks","preview/mutable-state","preview/state-containers","preview/borrow-checking","preview/borrow-arc-send-atomic-box","preview/dyn-interfaces","preview/box-ownership","preview/arc-sharing","preview/sends-capabilities","preview/atomic-ordering","preview/weak-pin-lifetimes","preview/borrow-typed","preview/borrow-lifetimes","preview/borrow-mut","preview/borrow-disjoint-fields","preview/borrow-nll-control-flow","preview/borrow-method-effects","preview/borrow-actor-state-projections","preview/borrow-actor-named-receivers","preview/borrow-suspension","preview/sendable-serializable","preview/freeze-share","preview/copy-deep-copy","preview/shared-rwlock","preview/guard","preview/ifnot-unless-guard","preview/lambdas","preview/lambdas-advanced","preview/closures-functors","preview/routine","preview/callable-body-styles","preview/visibility-modifiers","preview/function-pipeline","preview/actor-pipeline","preview/supervisor-mailbox","preview/trap","preview/trap-result","preview/defer-recover","preview/result-option","preview/result-option-end","preview/channel-bounded","preview/channel-probe","preview/channel-unbounded","preview/rx-observable","preview/rx-interop","preview/annotations-override","preview/result-explicit-capture","preview/result-patterns-typed","preview/typed-actor-messaging","preview/unary-actor-replies","preview/caret-return","preview/conditional-return","preview/optional-omittable","preview/susp-shorthand","preview/timers-sleep","preview/symbols","preview/generic-defaults","preview/collection-factories","preview/local-mutability","preview/sealed-classes","preview/typeof-operator","preview/ffi-aot","preview/error-traits","preview/enum-methods","preview/lambda-delimiters","preview/generic-inference-ascription","preview/typed-match-select","preview/static-select-plans","preview/dynamic-select-plans","preview/package-namespace-imports","preview/return-first-signatures","preview/operator-spellings","preview/checked-arithmetic-division","preview/actor-pipeline-bang-aliases","preview/actor-lifecycle-ready","preview/actor-pipe-without-ready","preview/data-oriented-layouts","preview/pkg-import-forms","preview/core-alloc-stdlib","preview/collections-inline-literals","preview/collection-literal-shapes","preview/immutable-vector-const","preview/immutable-vector-updates","preview/immutable-vector-rebinding","preview/immutable-list","preview/immutable-map-set","preview/immutable-collection-pipelines","preview/struct-record-pair-entry","preview/browser-websocket-client","preview/javascript-package-interop","preview/result-question-mark","preview/exception-unwind-hooks","preview/typed-supervisor-notices","preview/ownership-bang-operators","preview/tenantvm-capability-boundaries","preview/async-select-cancellation","preview/gpu-simd-collections","preview/copy-doublebang-flat-guest","preview/return-first-arrow-guest","preview/lambda-delimiters-guest","preview/collection-layout-soa-guest","preview/collection-layout-aos-guest","preview/collection-layout-aosoa-guest","preview/caret-return-guest","preview/result-guard-guest","preview/nested-option-result-guest","preview/borrow-nll-copy-guest"]);
// Previews whose exact source compiles and executes on the pinned compiler
// (oracle: example-backend-profile.json). All others report diagnostics.
const EXECUTABLE_PREVIEWS = new Set(["preview/binary-data","preview/bitwise","preview/pointers","preview/functional-pipelines","preview/actor-isolation","preview/ownership","preview/typed-messages","preview/error-propagation","preview/boolean-operators","preview/generators","preview/tasks-async","preview/match-values","preview/fib-match","preview/match-types-is","preview/use-using-with","preview/with-scoped-deadlines","preview/with-refined-integers","preview/with-refined-strings","preview/modules","preview/traits-interfaces","preview/diamond-inheritance","preview/classes-deferred-final","preview/data-shapes","preview/lexical-scope-pure","preview/suspends","preview/state-containers","preview/borrow-checking","preview/dyn-interfaces","preview/borrow-suspension","preview/freeze-share","preview/copy-deep-copy","preview/guard","preview/ifnot-unless-guard","preview/lambdas","preview/closures-functors","preview/routine","preview/callable-body-styles","preview/visibility-modifiers","preview/function-pipeline","preview/trap","preview/defer-recover","preview/result-option","preview/result-option-end","preview/result-explicit-capture","preview/typed-actor-messaging","preview/caret-return","preview/conditional-return","preview/optional-omittable","preview/susp-shorthand","preview/timers-sleep","preview/generic-defaults","preview/typeof-operator","preview/generic-inference-ascription","preview/operator-spellings","preview/checked-arithmetic-division","preview/core-alloc-stdlib","preview/immutable-vector-const","preview/immutable-vector-updates","preview/immutable-vector-rebinding","preview/immutable-list","preview/immutable-map-set","preview/immutable-collection-pipelines","preview/result-question-mark","preview/exception-unwind-hooks","preview/ownership-bang-operators","preview/copy-doublebang-flat-guest","preview/return-first-arrow-guest","preview/lambda-delimiters-guest","preview/collection-layout-soa-guest","preview/collection-layout-aos-guest","preview/collection-layout-aosoa-guest","preview/caret-return-guest","preview/result-guard-guest","preview/nested-option-result-guest","preview/borrow-nll-copy-guest"]);
const PATTERN_EXAMPLES = new Set(["patterns/singleton","patterns/factory-method","patterns/abstract-factory","patterns/builder","patterns/prototype","patterns/adapter","patterns/bridge","patterns/composite","patterns/decorator","patterns/facade","patterns/flyweight","patterns/proxy","patterns/chain-of-responsibility","patterns/command","patterns/interpreter","patterns/iterator","patterns/mediator","patterns/memento","patterns/observer","patterns/state","patterns/strategy","patterns/template-method","patterns/visitor","patterns/command-interface","patterns/observer-subject","patterns/visitor-multi-element","patterns/function-composition","patterns/higher-order-function","patterns/closure","patterns/currying","patterns/functor","patterns/applicative","patterns/monad","patterns/lens","patterns/continuation","patterns/fold","patterns/unfold","patterns/memoization","patterns/separate-code-data","patterns/immutable-transform","patterns/schema-as-data","patterns/array-of-structs","patterns/struct-of-arrays","patterns/array-of-struct-of-arrays","patterns/entity-component-system","patterns/data-pipeline","patterns/spectator","patterns/regulator","patterns/patch","patterns/extension","patterns/heterarchical-design","patterns/logging-aspect","patterns/transaction-aspect","patterns/authorization-aspect","patterns/caching-aspect","patterns/repository","patterns/unit-of-work","patterns/cqrs","patterns/event-sourcing","patterns/saga","patterns/dependency-injection","patterns/ports-adapters","patterns/publish-subscribe","patterns/producer-consumer","patterns/supervision","patterns/backpressure","patterns/retry","patterns/circuit-breaker"]);
const LABS = new Set(["labs/packed-color","labs/permission-mask","labs/ring-buffer","labs/signed-division","labs/short-circuit","labs/saturating-credit","labs/port-result","labs/optional-index","labs/retry-delay","labs/early-exit","labs/capture","labs/discard","labs/loan-scope","labs/snapshot","labs/handoff","labs/constructor","labs/partition","labs/watermark","labs/arena-generation","labs/arena-drain","labs/byte-budget","labs/byte-range","labs/upload-policy","labs/vec-reserve","labs/file-quota","labs/stream-pressure","labs/sample-period","labs/borrow-ranges","labs/fragmentation","labs/partial-write","labs/http-body","labs/dispatch-window","labs/billable-blocks","labs/meter-readers","labs/freight-volume","labs/earliest-train","labs/sensor-offset","labs/seat-allocation","labs/quote-sandbox"]);
const PROGRAMS = new Set(["programs/gray-code","programs/hamming-distance","programs/bit-reversal","programs/day-of-week","programs/leap-years","programs/shape-areas","programs/pascal-triangle","programs/modular-power","programs/climbing-stairs","programs/subset-sum","programs/cleanup-order","programs/retry-fallback","programs/validation-pipeline","programs/loan-schedule","programs/mandelbrot","programs/stack-machine","programs/matrix-fibonacci","programs/fizzbuzz","programs/fold-with-recur","programs/collatz","programs/gcd-lcm","programs/perfect-numbers","programs/prime-factors","programs/complex-rotation","programs/rational-numbers","programs/newton-sqrt","programs/simpson-integral","programs/token-bucket","programs/ackermann","programs/hanoi","programs/integer-sqrt","programs/n-queens","programs/cellular-automaton","programs/game-of-life","programs/monte-carlo-pi","programs/random-lcg","programs/circuit-breaker","programs/vending-machine","programs/task-fan-out","programs/binary-text","programs/decimal-text","programs/roman-numerals","programs/crc-8","programs/luhn-check","programs/canary-rollout","programs/fencing-token","programs/lamport-clock","programs/rendezvous-routing","programs/state-migration","programs/utf8-width","programs/varint-encoding","programs/websocket-length","programs/fletcher-checksum","programs/checked-narrowing","programs/binary-search-answer","programs/epoch-days","programs/running-variance"]);
const EXAMPLES = [...LABS, ...PROGRAMS, 'hello', 'fib', 'primes', 'conditions', 'overflow', 'error', 'classes', 'actors', 'enums', ...PREVIEW_EXAMPLES, ...PATTERN_EXAMPLES];
const samples = {};
async function loadSample(name) {
  if (!EXAMPLES.includes(name)) throw new Error('unknown example');
  if (!samples[name]) {
    const response = await fetch(new URL(`../examples/${name}.atto`, import.meta.url));
    if (!response.ok) throw new Error(`example download failed (${response.status})`);
    samples[name] = await response.text();
  }
  return samples[name];
}
const editor = document.querySelector('#source');
const output = document.querySelector('#output');
const summary = document.querySelector('#summary');
const runButton = document.querySelector('#run');
const compileButton = document.querySelector('#compile');
const stopButton = document.querySelector('#stop');
const selector = document.querySelector('#example');
const formatButton = document.querySelector('#format');
const checkFormatButton = document.querySelector('#check-format');
const supportLabel = document.querySelector('#example-support');
let working = false;
let formatting = false;
let sampleLoading = false;
let executionFenced = false;
function updateExampleSupport() {
  if (LABS.has(selector.value) || PROGRAMS.has(selector.value) || PATTERN_EXAMPLES.has(selector.value)) {
    supportLabel.textContent = 'Select Execute, then try the edit shown in the opening comments and run again.';
    supportLabel.dataset.support = 'runnable';
  } else if (selector.value === 'preview/result-guard-guest') {
    supportLabel.textContent = 'This compiler binds with Err(message). See “Result • explicit payload capture” for the newer Err.(-> message) syntax.';
    supportLabel.dataset.support = 'runnable';
  } else if (selector.value === 'preview/trap') {
    supportLabel.textContent = 'Legacy pinned-compiler demonstration: trap returns Option here. Canonical AttoLang uses Result; select the trap-to-Result preview for the current language contract.';
    supportLabel.dataset.support = 'runnable';
  } else if (selector.value === 'preview/trap-result') {
    supportLabel.textContent = 'Canonical language contract: trap returns Result. The pinned Rust/Wasm binary does not compile this preview yet; no guest artifact is available.';
    supportLabel.dataset.support = 'preview';
  } else if (EXECUTABLE_PREVIEWS.has(selector.value)) {
    supportLabel.textContent = 'Language showcase — compiles and runs with the pinned Rust/Wasm compiler; formatting not yet supported';
    supportLabel.dataset.support = 'runnable';
  } else if (PREVIEW_EXAMPLES.has(selector.value)) {
    supportLabel.textContent = 'Language preview — syntax only with the pinned Rust/Wasm compiler. Compile or Execute shows real diagnostics for this unmodified example; no actor guest is claimed.';
    supportLabel.dataset.support = 'preview';
  } else if (selector.value.startsWith('saved:') || selector.value === 'custom:new') {
    supportLabel.textContent = 'Custom program — compiler support depends on source';
    supportLabel.dataset.support = 'custom';
  } else {
    supportLabel.textContent = 'Runnable with the pinned browser compiler';
    supportLabel.dataset.support = 'runnable';
  }
  const preview = PREVIEW_EXAMPLES.has(selector.value) || PATTERN_EXAMPLES.has(selector.value);
  // Language previews must be testable through the real compiler, not
  // silently disabled or claimed runnable. Admission is decided by Wasm.
  const controlsDisabled = working || formatting || sampleLoading || executionFenced;
  runButton.disabled = controlsDisabled;
  compileButton.disabled = controlsDisabled;
  formatButton.disabled = controlsDisabled || preview;
  checkFormatButton.disabled = controlsDisabled || preview;
  runButton.title = 'Compile then execute with the pinned Rust/Wasm compiler';
  compileButton.title = 'Compile with the pinned Rust/Wasm compiler; show diagnostics on rejection';
  if (executionFenced) {
    supportLabel.textContent = 'Worker retirement unconfirmed. Reload the page before running or formatting again.';
    supportLabel.dataset.support = 'fenced';
  }
}

updateExampleSupport();

const shareButton = document.querySelector('#share');
const downloadButton = document.querySelector('#download');
const diagnostics = document.querySelector('#diagnostics');
const status = document.querySelector('#status');
const bytesLabel = document.querySelector('#bytes');
const wasmPreview = document.querySelector('#wasm-preview');
// Readiness inspection is deliberately separate from migration consent.
const inspectStorageButton = document.querySelector('#inspect-program-storage');
const storageStatus = document.querySelector('#program-storage-status');
const migrateButton=document.querySelector('#confirm-program-migration');
const exportLegacyRecovery=document.querySelector('#export-legacy-recovery');
const exportTransactionalRecovery=document.querySelector('#export-transactional-recovery');
let migrationConsent=null,storageInspectionGeneration=0,storageControlBusy=false;
function clearMigrationConsent(){
  migrationConsent=null;
  ++storageInspectionGeneration;
  migrateButton.disabled=true;
}
function storageControlsBusy(value){
  storageControlBusy=value;
  inspectStorageButton.disabled=exportLegacyRecovery.disabled=exportTransactionalRecovery.disabled=value;
  migrateButton.disabled=value||migrationConsent===null;
}
function downloadRecoveryFile(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  try{const link=document.createElement('a');link.href=url;link.download=name;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),5000);}
}
// Select once per page. A present or unreadable marker must never permit a
// writable legacy fallback, even if opening the transactional session fails.
let authorityPresent=true;
try { authorityPresent=window.localStorage.getItem(STORAGE_AUTHORITY_KEY)!==null; }
catch { /* fail closed; built-in examples and unsaved editor remain usable */ }
const librarySession=authorityPresent?deferredEditorLibrarySession(async()=>{
  const {openActiveProgramSession}=await import('./program-library-idb.js');
  let channel;
  try {
    if(typeof BroadcastChannel==='function')
      channel=new BroadcastChannel('atto.playground.saved-programs.changes.v1');
    const session=await openActiveProgramSession({channel});
    storageStatus.textContent='Transactional saved-program storage active in this page.';
    return session;
  }catch(error){
    channel?.close();
    storageStatus.textContent='Transactional storage unavailable. Saved-program writes blocked; inspect recovery state.';
    throw error;
  }
}):null;
if(authorityPresent)storageStatus.textContent='Checking existing transactional authority…';
window.addEventListener('storage',event=>{
  if(event.key===STORAGE_AUTHORITY_KEY||event.key===STORAGE_KEY||event.key===null){
    clearMigrationConsent();
    storageStatus.textContent='Storage may have changed. Check readiness again; preserve unsaved code before reloading.';
  }
});
inspectStorageButton.addEventListener('click', async () => {
  if (storageControlBusy) return;
  clearMigrationConsent();
  const request=storageInspectionGeneration;
  storageControlsBusy(true);
  storageStatus.textContent = 'Checking saved-program storage…';
  try {
    const {inspectStorageCutover}=await import('./program-library-idb.js');
    const inspected=await inspectStorageCutover();
    if(request!==storageInspectionGeneration)return;
    const {inspection:state,plan}=inspected;
    if(['begin','resume-create','finalize'].includes(plan.kind)&&typeof navigator.locks?.request==='function')
      migrationConsent=inspected;
    if(plan.kind==='open-active'){
      storageStatus.textContent=authorityPresent?'Transactional library verified. Reload if this session is fenced.':'Transactional library verified. Reload to open it.';
      return;
    }
    if(plan.kind==='resume-create'||plan.kind==='finalize'){
      storageStatus.textContent='Migration pending. Saved-program writes blocked; explicit recovery required.';
      return;
    }
    const messages = {
      'migration-required': 'Migration requires consent. '+state.legacyProgramCount+' legacy program(s); export a backup first.',
      'ready': 'Existing transactional library found ('+state.programCount+' program(s)). Authority mismatch; recovery required.',
      'legacy-diverged': 'Legacy and transactional storage differ. Recovery is required before migration.',
      'invalid-legacy': 'Legacy storage is malformed. Do not overwrite it; recovery is required.',
      'incomplete-library': 'Transactional initialization is incomplete. Recovery is required.'
    };
    storageStatus.textContent = (plan.kind==='blocked'?'Recovery required: '+plan.reason+'. ': '') +
      (messages[state.kind] ?? 'Storage state unavailable; no migration performed.');
  } catch {
    storageStatus.textContent = 'Storage check failed or changed during inspection. Retry; no migration performed.';
  } finally { storageControlsBusy(false); }
});
migrateButton.addEventListener('click',async()=>{
  if(storageControlBusy||migrationConsent===null)return;
  const consent=migrationConsent;
  // A browser cannot prove that older, nonparticipating tabs have closed.
  // Require explicit acknowledgement and never reload or overwrite the editor.
  if(!window.confirm('Experimental migration: have you exported backups, preserved unsaved code, and closed all other playground tabs? Original legacy data is retained. Continue?'))return;
  if(consent!==migrationConsent)return;
  clearMigrationConsent();
  storageControlsBusy(true);
  storageStatus.textContent='Migrating saved-program storage…';
  try{
    const {executeStorageCutover}=await import('./program-library-idb.js');
    await executeStorageCutover({consent});
    storageStatus.textContent='Migration verified. Preserve unsaved code, then reload manually to open transactional storage.';
  }catch{
    storageStatus.textContent='Migration did not complete. Check readiness again and export recovery data; do not reset storage.';
  }finally{storageControlsBusy(false);}
});
exportLegacyRecovery.addEventListener('click',()=>{
  if(storageControlBusy)return;
  try{
    const raw=window.localStorage.getItem(STORAGE_KEY);
    if(raw!==null&&(typeof raw!=='string'||raw.length>MAX_STORAGE_CODE_UNITS))
      throw new Error('Legacy export exceeds limit');
    // JSON string envelope preserves exact UTF-16 code units, even malformed
    // JSON or lone surrogates. This is recovery evidence, not an import file.
    downloadRecoveryFile('atto-legacy-recovery.json',JSON.stringify({format:'atto.playground.legacy-recovery.v1',raw}));
    storageStatus.textContent='Original legacy recovery data exported.';
  }catch{storageStatus.textContent='Legacy recovery export unavailable; no data changed.';}
});
exportTransactionalRecovery.addEventListener('click',async()=>{
  if(storageControlBusy)return;
  storageControlsBusy(true);
  try{
    const {readProgramLibraryForRecovery}=await import('./program-library-idb.js');
    const {manifest,parts}=await readProgramLibraryForRecovery();
    downloadRecoveryFile('atto-transactional-recovery.json',JSON.stringify({manifest,parts}));
    storageStatus.textContent='Transactional recovery bundle exported.';
  }catch{storageStatus.textContent='Transactional recovery export unavailable; no data changed.';}
  finally{storageControlsBusy(false);}
});
// Restoration is an import into a verified active library, not an authority
// repair or a rollback of its revision. Never discard unrelated records.
const restoreFile=document.querySelector('#restore-recovery-file');
const restorePolicy=document.querySelector('#restore-recovery-policy');
const previewBundleButton=document.querySelector('#preview-recovery-bundle');
const applyBundleButton=document.querySelector('#apply-recovery-bundle');
const restoreStatus=document.querySelector('#restore-recovery-status');
let bundleConsent=null,bundleGeneration=0,bundleBusy=false;
function clearBundleConsent(){
  bundleConsent=null;++bundleGeneration;applyBundleButton.disabled=true;
}
function bundleControls(value){
  bundleBusy=value;
  restoreFile.disabled=restorePolicy.disabled=previewBundleButton.disabled=value||!librarySession;
  applyBundleButton.disabled=value||!bundleConsent||!librarySession;
}
restoreFile.addEventListener('change',()=>{
  clearBundleConsent();restoreStatus.textContent='Verify the selected bundle before restoring.';
});
restorePolicy.addEventListener('change',()=>{
  clearBundleConsent();restoreStatus.textContent='Conflict policy changed; verify the bundle again.';
});
window.addEventListener('storage',event=>{
  if(event.key===STORAGE_AUTHORITY_KEY||event.key===STORAGE_KEY||event.key===null)clearBundleConsent();
});
previewBundleButton.addEventListener('click',async()=>{
  if(bundleBusy||!librarySession)return;
  clearBundleConsent();const generation=bundleGeneration;
  const file=restoreFile.files?.[0],policy=restorePolicy.value;
  if(!file){restoreStatus.textContent='Choose a recovery bundle first.';return;}
  bundleControls(true);
  try{
    const {MAX_RECOVERY_BUNDLE_BYTES,previewRecoveryBundle}=await import('./program-library-idb.js');
    if(file.size>MAX_RECOVERY_BUNDLE_BYTES)throw new Error('Bundle exceeds size limit');
    const text=await file.text();
    const preview=await previewRecoveryBundle(text,librarySession);
    if(generation!==bundleGeneration)return;
    if(policy==='reject'&&preview.collisions.length){
      restoreStatus.textContent='Bundle verified, but names conflict. Choose an explicit conflict policy and preview again.';
      return;
    }
    bundleConsent={text,policy,revision:preview.revision,programCount:preview.programCount,collisions:preview.collisions.length};
    restoreStatus.textContent='Verified '+preview.programCount+' program(s); '+preview.collisions.length+' name conflict(s); target revision '+preview.revision+'.';
  }catch{restoreStatus.textContent='Bundle verification failed or active storage unavailable. No records changed.';}
  finally{bundleControls(false);}
});
applyBundleButton.addEventListener('click',async()=>{
  if(bundleBusy||!bundleConsent||!librarySession)return;
  const consent=bundleConsent;
  if(!window.confirm('Restore '+consent.programCount+' program(s) using policy '+consent.policy+'? Unrelated programs and editor source will be preserved.'))return;
  if(bundleConsent!==consent)return;
  clearBundleConsent();bundleControls(true);
  try{
    const result=await librarySession.commit({kind:'restoreBundle',bundleText:consent.text,onConflict:consent.policy},consent.revision);
    restoreStatus.textContent='Recovery bundle restored at revision '+result.revision+'. Current editor contents unchanged.';
    restoreFile.value='';
  }catch{restoreStatus.textContent='Restore rejected. Verify the bundle and current revision again; no records overwritten.';}
  finally{bundleControls(false);}
});
bundleControls(false);
if(!librarySession)restoreStatus.textContent='Restore requires a verified active transactional library. Migration or recovery may be needed first.';
// Recovery is explicitly enabled and isolated from the saved-program library.
// No database is opened, and no source is written, on ordinary entry.
let draftLibraryPromise;
function recoveryLibrary() {
  if (!draftLibraryPromise) {
    draftLibraryPromise = import('./program-library-idb.js')
      .then(({openProgramLibrary}) => openProgramLibrary({name:'atto.playground.draft-recovery.v1'}))
      .catch(error => { draftLibraryPromise = undefined; throw error; });
  }
  return draftLibraryPromise;
}
const recovery = {
  readDrafts: async () => (await recoveryLibrary()).readDrafts(),
  checkpointDraft: async (draft,revision) => (await recoveryLibrary()).checkpointDraft(draft,revision),
  discardDraft: async (id,revision) => (await recoveryLibrary()).discardDraft(id,revision)
};
const picker = installProgramPicker({
  selector, editor, nameInput: document.querySelector('#program-name'),
  saveButton: document.querySelector('#save-custom'), deleteButton: document.querySelector('#delete-custom'),
  savedGroup: document.querySelector('#saved-programs'), status, loadSample,
  onSelectionChange: updateExampleSupport,
  onSelectionStart: invalidateArtifact,
  onLoadingChange: loading => { sampleLoading = loading; updateExampleSupport(); },
  exportButton: document.querySelector('#export-custom'), importButton: document.querySelector('#import-custom'),
  importFile: document.querySelector('#import-file'), librarySession
});
// A search result goes through the picker's own change handler, so unsaved work is still protected.
installExampleSearch({
  input: document.querySelector('#example-search'), list: document.querySelector('#example-results'),
  status: document.querySelector('#example-search-status'),
  onPick: id => { selector.value = id; selector.dispatchEvent(new Event('change')); }
});
// Source-only lab uses the same picker; attaching does not itself authorize writes.
export function attachDraftRecovery(options) { return picker.attachDraftRecovery(options); }
const recoveryEnable = document.querySelector('#enable-recovery');
recoveryEnable.addEventListener('click', () => {
  if (recoveryEnable.disabled) return;
  recoveryEnable.disabled = true;
  attachDraftRecovery({library: recovery,
    list: document.querySelector('#draft-list'), checkpointButton: document.querySelector('#checkpoint-draft'),
    restoreButton: document.querySelector('#restore-draft'), discardButton: document.querySelector('#discard-draft'),
    refreshButton: document.querySelector('#refresh-drafts'), recoveryStatus: document.querySelector('#recovery-status'),
    autoCheckbox: document.querySelector('#auto-checkpoint')});
});
window.addEventListener('pagehide',event=>{
  if(!event.persisted){picker.close();librarySession?.close();}
});
const tabNames = ['console', 'diagnostics', 'wasm'];
const tabButtons = tabNames.map(name => document.querySelector('#tab-' + name));
function selectTab(name, focus = false) {
  for (const tab of tabNames) {
    const selected = tab === name;
    const button = document.querySelector('#tab-' + tab);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    document.querySelector('#panel-' + tab).hidden = !selected;
    if (selected && focus) button.focus();
  }
}
for (const [index, button] of tabButtons.entries()) {
  button.addEventListener('click', () => selectTab(tabNames[index]));
  button.addEventListener('keydown', event => {
    const move = { ArrowRight: 1, ArrowLeft: -1, Home: -index, End: tabNames.length - 1 - index }[event.key];
    if (move === undefined) return;
    event.preventDefault();
    selectTab(tabNames[(index + move + tabNames.length) % tabNames.length], true);
  });
}
function showDiagnostic(value) {
  const item = formatDiagnostic(value);
  const link = document.createElement('button');
  link.type = 'button';
  link.className = 'diagnostic-link';
  link.textContent = item.line + ':' + item.column + ' ' + item.message;
  link.setAttribute('aria-label', 'Go to line ' + item.line + ', column ' + item.column + ': ' + item.message);
  link.addEventListener('click', () => jumpTo(item.line, item.column));
  diagnostics.replaceChildren(link);
  const guidance = compilerDiagnosticGuidance(item);
  if (guidance) {
    const hint = document.createElement('p');
    hint.className = 'diagnostic-guidance';
    hint.textContent = guidance; // DOM text only; never interpolate source or diagnostics as HTML.
    diagnostics.append(hint);
  }
  return Boolean(guidance);
}
const jumpTo = installEditor(editor, {
  gutter: document.querySelector('#line-gutter'),
  cursor: document.querySelector('#cursor'),
  onRun: () => { if (!working && !formatting) run(); },
  onFormat: () => { if (!working && !formatting) formatCode(false); }
});
const workerTask = createWorkerTask();
const formatterTask = createWorkerTask();
const FORMAT_DEADLINE_MS = 6000;
const COMPILE_DEADLINE_MS = 10000;
// Hard wall-clock isolation budget, not an Atto scoped timeout.
const RUN_DEADLINE_MS = 3000;
const TASK_RUN_DEADLINE_MS = 10000; // includes real timer waits and worker startup
const RUN_STOP_GRACE_MS = 100;
let runGeneration = 0;
let lastWasm = null;

const splitter = document.querySelector('#splitter');
const workbench = document.querySelector('.workbench');
let editorPaneWidth = 53;
function resizeEditorPane(value) {
  if (!Number.isFinite(value)) return;
  editorPaneWidth = Math.max(25, Math.min(75, Math.round(value)));
  workbench.style.setProperty('--editor-pane-width', editorPaneWidth + '%');
  splitter.setAttribute('aria-valuenow', String(editorPaneWidth));
}
function resizeFromPointer(event) {
  const bounds = workbench.getBoundingClientRect();
  if (bounds.width > 0) resizeEditorPane((event.clientX - bounds.left) * 100 / bounds.width);
}
splitter.addEventListener('pointerdown', event => {
  if (event.button !== 0 && event.pointerType !== 'touch') return;
  event.preventDefault();
  splitter.setPointerCapture(event.pointerId);
  resizeFromPointer(event);
});
splitter.addEventListener('pointermove', event => {
  if (splitter.hasPointerCapture(event.pointerId)) resizeFromPointer(event);
});
function endResize(event) {
  if (splitter.hasPointerCapture(event.pointerId)) splitter.releasePointerCapture(event.pointerId);
}
splitter.addEventListener('pointerup', endResize);
splitter.addEventListener('pointercancel', endResize);
splitter.addEventListener('dblclick', () => resizeEditorPane(53));
splitter.addEventListener('keydown', event => {
  const next = {
    ArrowLeft: editorPaneWidth - 5,
    ArrowRight: editorPaneWidth + 5,
    Home: 25,
    End: 75,
    '0': 53
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  resizeEditorPane(next);
});


function display(message, kind = 'neutral') {
  output.textContent = message;
  summary.textContent = kind === 'error' ? 'Failed' : kind === 'success' ? 'Completed' : 'Ready';
  summary.dataset.kind = kind;
}
function fenceIfNeeded() {
  if (!workerTask.isFenced() && !formatterTask.isFenced()) return false;
  executionFenced = true;
  invalidateArtifact();
  updateExampleSupport();
  status.textContent = 'Worker termination unconfirmed';
  display('Worker termination unconfirmed. Reload before running or formatting again.', 'error');
  return true;
}
function setRunning(value) {
  working = value;
  runButton.disabled = value || executionFenced;
  compileButton.disabled = value || executionFenced;
  stopButton.disabled = !value;
  editor.readOnly = value;
  selector.disabled = value;
  formatButton.disabled = value || executionFenced || PREVIEW_EXAMPLES.has(selector.value);
  checkFormatButton.disabled = value || executionFenced || PREVIEW_EXAMPLES.has(selector.value);
  if (value) status.textContent = 'Compiling';
  else if (status.textContent === 'Compiling' || status.textContent === 'Executing') status.textContent = 'Ready';
}
async function run({ execute = true } = {}) {
  if (working || formatting || sampleLoading || executionFenced) return;
  // All cataloged previews use the same pinned compiler and worker sandbox. A
  // diagnostic means no executable artifact exists; never run old bytes.
  const generation = ++runGeneration;
  setRunning(true);
  lastWasm = null;
  downloadButton.disabled = true;
  diagnostics.textContent = 'No diagnostics.';
  wasmPreview.textContent = 'No compiled artifact yet.';
  selectTab('console');
  bytesLabel.textContent = '—';
  display('Compiling Atto source inside WebAssembly…');
  try {
    const start = performance.now();
    const compiled = await workerTask.request(new URL('./compiler-worker.js', import.meta.url), { source: editor.value }, COMPILE_DEADLINE_MS, 'Compilation');
    if (generation !== runGeneration) return;
    if (!compiled.ok) {
      const missingFeature = showDiagnostic(compiled.diagnostics?.[0]);
      status.textContent = missingFeature ? 'Compiler feature unavailable' : 'Compiler error';
      selectTab('diagnostics');
      display('Compilation failed. No WebAssembly artifact was produced.', 'error');
      return;
    }
    lastWasm = compiled.wasm;
    wasmPreview.textContent = formatWasm(lastWasm);
    bytesLabel.textContent = `${lastWasm.byteLength} bytes`;
    downloadButton.disabled = false;
    if (!execute) {
      status.textContent = 'Compiled';
      display(`Compilation succeeded · ${lastWasm.byteLength} bytes of WebAssembly. Click Execute to run this program.`, 'success');
      selectTab('wasm');
      return;
    }
    status.textContent = 'Executing';
    // A cross-origin isolated page gives the tenant Worker a shared channel:
    // the runner then becomes an OresVM carrier with supervisor CONTROL.
    const payload = carrierSupported() ? { wasm: lastWasm, channel: createCarrierChannel() } : { wasm: lastWasm };
    const executed = await workerTask.request(new URL('./runner-worker.js', import.meta.url), payload, compiled.taskGuest === true ? TASK_RUN_DEADLINE_MS : RUN_DEADLINE_MS, 'Execution', { cooperativeStopMs: RUN_STOP_GRACE_MS });
    if (generation !== runGeneration) return;
    const printed = executed.stdout ? executed.stdout + (executed.truncated ? '\n[output truncated]\n' : '') + (executed.stdout.endsWith('\n') ? '' : '\n') : '';
    if (!executed.ok) {
      status.textContent = 'Runtime error';
      display(`${printed}${executed.message}`, 'error');
      return;
    }
    status.textContent = 'Completed';
    const actorNote = executed.actors ? ` · ${executed.actors} actor${executed.actors === 1 ? '' : 's'} in one tenant worker` : '';
    const schedulerNote = executed.scheduler === 'carrier' ? ' · OresVM carrier thread'
      : executed.scheduler === 'event-loop' ? ' · OresVM event-loop driver (page not cross-origin isolated)' : '';
    display(`${printed}main() → ${executed.value}\n\nCompiled ${lastWasm.byteLength} bytes of Wasm · ${Math.round(performance.now() - start)} ms${actorNote}${schedulerNote}`, 'success');
  } catch (error) {
    if (generation === runGeneration && !fenceIfNeeded()) {
      status.textContent = 'Worker error';
      display(`E_HOST: ${error.message}`, 'error');
    }
  } finally { if (generation === runGeneration) setRunning(false); }
}

/** Run the actual Rust formatter in an isolated, time-limited browser worker.
 * No mutation happens until the worker returns a successful complete result.
 * Browser undo is preserved with native insertText where supported.
 */
async function formatCode(checkOnly) {
  if (working || formatting || sampleLoading || executionFenced) return;
  if (PREVIEW_EXAMPLES.has(selector.value)) {
    status.textContent = 'Preview only';
    display('Language preview only: the pinned formatter does not support this syntax. Choose Custom + to experiment.');
    return;
  }
  const before = editor.value, start = editor.selectionStart, end = editor.selectionEnd;
  formatting = true;
  formatButton.disabled = checkFormatButton.disabled = runButton.disabled = compileButton.disabled = true;
  editor.readOnly = true;
  selector.disabled = true;
  status.textContent = checkOnly ? 'Checking canonical formatting' : 'Formatting locally';
  try {
    const result = await formatterTask.request(
      new URL('./formatter-worker.js', import.meta.url), {source:before},
      FORMAT_DEADLINE_MS, 'Formatting'
    );
    if (before !== editor.value) {
      status.textContent = 'Source changed; formatting result discarded';
      return;
    }
    if (!result?.ok) {
      status.textContent = 'Formatter rejected source';
      display('E_FORMAT: ' + (result?.diagnostic || 'Unknown formatter error'), 'error');
      return;
    }
    if (typeof result.formatted !== 'string' ||
      new TextEncoder().encode(result.formatted).length > 262144) {
      throw new Error('Invalid or oversized formatter result');
    }
    if (checkOnly) {
      status.textContent = result.formatted === before ? 'Canonical formatting verified' : 'Formatting differs — click Format to apply';
      return;
    }
    if (result.formatted === before) {
      status.textContent = 'Already canonically formatted';
      return;
    }
    // A single editor edit supports native Ctrl+Z undo where the browser
    // implements insertText; otherwise preserve the textarea selection.
    editor.readOnly = false;
    editor.focus();
    editor.setSelectionRange(0, before.length);
    let changed = false;
    try { changed = document.execCommand('insertText', false, result.formatted); } catch { /* older browsers */ }
    if (!changed || editor.value !== result.formatted) {
      editor.setRangeText(result.formatted, 0, editor.value.length, 'end');
    }
    editor.setSelectionRange(mapFormatCaret(before, result.formatted, start),
      mapFormatCaret(before, result.formatted, end));
    editor.dispatchEvent(new Event('input', {bubbles:true}));
    status.textContent = 'Formatted locally using canonical Rust Wasm';
  } catch(error) {
    if (!fenceIfNeeded()) {
      status.textContent = 'Formatter unavailable';
      display('E_FORMAT: ' + String(error?.message || error), 'error');
    }
  } finally {
    formatting = false;
    editor.readOnly = working;
    selector.disabled = working;
    updateExampleSupport();
  }
}

async function stop() {
  if (!working || stopButton.disabled) return;
  // Invalidate the old run before resolving its pending worker request.
  runGeneration++;
  stopButton.disabled = true;
  status.textContent = 'Stopping';
  await workerTask.cancelAndWait();
  setRunning(false);
  if (fenceIfNeeded()) return;
  invalidateArtifact();
  status.textContent = 'Cancelled';
  display('Compilation or execution cancelled.', 'neutral');
}
// Share admission is byte-based in both directions; an empty draft is valid.
const MAX_SHARE_BYTES = 4096;
function encodeShareBytes(bytes) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromHash() {
  const match = /^#code=([A-Za-z0-9_-]{0,5462})$/.exec(location.hash);
  if (!match) return null;
  try {
    const b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), char => char.charCodeAt(0));
    if (bytes.length > MAX_SHARE_BYTES || encodeShareBytes(bytes) !== match[1]) return null;
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch { return null; }
}
async function share() {
  const source = editor.value;
  // Avoid allocating an unbounded encoded buffer for oversized editor input.
  if (source.length > MAX_SHARE_BYTES) { display('Source too large to share in a URL.', 'error'); return; }
  const bytes = new TextEncoder().encode(source);
  if (bytes.length > MAX_SHARE_BYTES) { display('Source too large to share in a URL.', 'error'); return; }
  if (new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) !== source) {
    display('Source contains invalid Unicode and cannot be shared losslessly.', 'error'); return;
  }
  const url = new URL(location.href);
  // A copied source link must not carry showcase/smoke autorun or create flags.
  url.search = '';
  url.hash = 'code=' + encodeShareBytes(bytes);
  history.replaceState(history.state, '', url);
  try {
    await navigator.clipboard.writeText(url.toString());
    if (editor.value === source && location.href === url.href) status.textContent = 'Share link copied';
  } catch {
    if (editor.value === source && location.href === url.href) status.textContent = 'Copy URL from address bar';
  }
}
function download() {
  if (!lastWasm || executionFenced) return;
  const blob = new Blob([lastWasm], { type: 'application/wasm' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'main.wasm';
  a.click();
  // Avoid cancelling a pending browser download by revoking synchronously.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function invalidateArtifact() {
  lastWasm = null;
  downloadButton.disabled = true;
  bytesLabel.textContent = '—';
  diagnostics.textContent = 'No diagnostics.';
  wasmPreview.textContent = 'No compiled artifact yet.';
  if (!working && !executionFenced) {
    status.textContent = 'Source edited';
    selectTab('console');
    display('Source changed. Run to compile.');
  }
}
editor.addEventListener('input', invalidateArtifact);

runButton.addEventListener('click', () => run());
compileButton.addEventListener('click', () => run({ execute: false }));
formatButton.addEventListener('click', () => formatCode(false));
checkFormatButton.addEventListener('click', () => formatCode(true));
stopButton.addEventListener('click', stop);
shareButton.addEventListener('click', share);
downloadButton.addEventListener('click', download);
// Public showcase deep links only accept the independently guest-tested catalog.
// Arbitrary query values, syntax-only previews and #code shares are never autorun.
const entryParams = new URLSearchParams(location.search);
const linkedExample = entryParams.get('example');
const verifiedExample = EXECUTABLE_PREVIEWS.has(linkedExample) ? linkedExample : null;
status.textContent = 'Loading';
(async () => {
  const shared = fromHash();
  // A malformed source link is an editing request too, never permission to
  // fall back to a runnable example or the internal smoke flags.
  if (location.hash.startsWith('#code=') && shared === null) {
    try { await picker.initialize(null, 'custom:new'); }
    catch (error) { display('E_HOST: ' + error.message, 'error'); return; }
    status.textContent = 'Invalid share link';
    display('Invalid or oversized shared source. Nothing was executed.', 'error');
    return;
  }
  // Creation is an explicit editing action, never an execution request.
  if (['', '1'].includes(entryParams.get('create')) && shared === null) {
    try { await picker.initialize(null, 'custom:new'); }
    catch (error) { display(`E_HOST: ${error.message}`, 'error'); }
    return;
  }
  try {
    const loaded = await picker.initialize(shared, shared === null ? (verifiedExample || 'hello') : 'hello');
    if (loaded === false) return;
  }
  catch (error) { display(`E_HOST: ${error.message}`, 'error'); return; }
  status.textContent = 'Ready';
  // The test-only smoke parameter retains precedence. Showcase autorun is
  // restricted to approved examples, not custom programs or source fragments.
  const smoke = entryParams.get('smoke');
  if (smoke === '1' && shared === null && !entryParams.has('example')) run();
  else if (smoke === 'error' && shared === null && !entryParams.has('example')) {
    // Keep the test-only error smoke mode from replacing a shared source or
    // promoting an otherwise non-executable preview deep link into an autorun.
    selector.value = 'error'; editor.value = await loadSample('error'); run();
  }
  else if (shared === null && verifiedExample && entryParams.get('run') === '1'
      && selector.value === verifiedExample) run();
})();

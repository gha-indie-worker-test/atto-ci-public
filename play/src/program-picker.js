import { readPrograms, saveProgram, deleteProgram, exportPrograms, importPrograms, decodeBackup, MAX_BACKUP_BYTES } from './saved-programs.js';

// A present authority marker must never fall back to legacy storage.
// Open once on demand; a failed/closed session stays fenced until reload.
export function deferredEditorLibrarySession(open) {
  if (typeof open !== 'function') throw new TypeError('Session opener required');
  let opening, active, unsubscribe, closed = false;
  const listeners = new Set();
  const assertOpen = () => { if (closed) throw Error('Program library session closed'); };
  const notify = state => {
    if (!closed) for (const listener of [...listeners]) {
      try { listener(structuredClone(state)); } catch { /* advisory UI notification */ }
    }
  };
  async function get() {
    assertOpen();
    if (!opening) opening = Promise.resolve().then(open).then(session => {
      if (closed) { session.close(); throw Error('Program library session closed'); }
      try { unsubscribe = session.subscribe(notify); }
      catch (error) { session.close(); throw error; }
      active = session;
      return session;
    });
    const session = await opening;
    assertOpen();
    return session;
  }
  return {
    subscribe(listener) {
      assertOpen();
      if (typeof listener !== 'function') throw new TypeError('Listener required');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async refresh() { const session = await get(); assertOpen(); return session.refresh(); },
    async load(name) { const session = await get(); assertOpen(); return session.load(name); },
    async exportBackup() { const session = await get(); assertOpen(); return session.exportBackup(); },
    async commit(operation, revision) {
      const captured = structuredClone(operation);
      const session = await get(); assertOpen();
      return session.commit(captured, revision);
    },
    close() {
      if (closed) return;
      closed = true;
      listeners.clear();
      try { unsubscribe?.(); } finally { active?.close(); }
    }
  };
}

/** Keep native editor and built-in samples; user programs are explicitly saved
 * only to this origin's localStorage, never sent to a program service.
 */
export function installProgramPicker({ selector, editor, nameInput, saveButton, deleteButton,
  savedGroup, status, loadSample, onSelectionChange = () => {},
  onSelectionStart = () => {}, onLoadingChange = () => {}, exportButton = null, importButton = null, importFile = null, librarySession = null, draftRecovery = null }) {
  let currentSelection = 'hello', customMode = false, selectedName = null;
  let cleanSource = '', generation = 0, editorIntent = 0, pending = false, writingSource = false;
  let loadedRevision = null, storageBusy = false, newestLibrary = null, unsavedDraft = false;
  let loadedLocalRecord = null;
  let queueAutoCheckpoint=()=>{},resetAutoCheckpoint=()=>{};
  // A localStorage record observation is a stale-edit guard, not a cross-tab transaction.
  const localRecord = name => readPrograms(storage()).find(p => p.name === name) ?? null;
  const sameRecord = (a,b) => a === null || b === null ? a === b :
    a.name === b.name && a.source === b.source && a.updatedAt === b.updatedAt;
  const requireLocalRecord = (name, expected) => {
    if (!sameRecord(localRecord(name), expected))
      throw new Error('Saved program changed in another tab; reload it or save under a new name');
  };
  const tell = message => { status.textContent = message; };
  const notify = () => onSelectionChange(selector.value);
  const storage = () => window.localStorage; // getter may throw: caught at use sites
  const isDirty = () => customMode && (unsavedDraft || editor.value !== cleanSource ||
    nameInput.value.trim() !== (selectedName ?? ''));
  // Warn on program switches, not beforeunload: browser modal unload dialogs
  // blocked real Chromium automation and cannot be reliably customized.
  const edit = source => {
    writingSource = true;
    try {
    editor.value = source;
    // Loading another example must start at line 1, not inherit the previous
    // program's scroll/caret position (which can hide the opening comments).
    editor.setSelectionRange(0, 0);
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    cleanSource = source;
    } finally { writingSource = false; }
  };
  function cancelPending() {
    if (!pending) return;
    ++generation;
    pending = false;
    selector.value = currentSelection;
    notify();
    onLoadingChange(false);
  }
  editor.addEventListener('input', () => {
    if (!writingSource) { ++editorIntent; cancelPending(); queueAutoCheckpoint(); }
  });
  nameInput.addEventListener('input', () => {
    if (!writingSource) { ++editorIntent; cancelPending(); queueAutoCheckpoint(); }
  });
  const controls = (enabled, savedName = null) => {
    customMode = enabled;
    selectedName = savedName;
    loadedRevision = null;
    loadedLocalRecord = null;
    unsavedDraft = false;
    nameInput.hidden = saveButton.hidden = !enabled;
    deleteButton.hidden = !enabled || savedName === null;
    nameInput.value = savedName || '';
  };
  // A peer notification updates only the options, never the editor's source
  // or its observed edit revision. Keep a deleted selection visible until
  // the user explicitly switches or resolves the conflict.
  function renderPrograms(programs, selected = selector.value) {
    const options = programs.map(({name}) => new Option(name, 'saved:' + name));
    if (selected.startsWith('saved:') && !options.some(o => o.value === selected))
      options.push(new Option(selected.slice(6) + ' (no longer saved)', selected));
    savedGroup.replaceChildren(...options);
    selector.value = selected;
    notify();
  }
  function observeLibrary(state, selected = selector.value) {
    if (newestLibrary === null || state.revision > newestLibrary.revision)
      newestLibrary = state;
    renderPrograms(newestLibrary.programs, selected);
  }
  const unsubscribe = librarySession?.subscribe(state => observeLibrary(state));
  async function storageAction(action) {
    if (storageBusy) return;
    storageBusy = true;
    const buttons = [selector, saveButton, deleteButton, exportButton, importButton].filter(Boolean);
    const disabled = buttons.map(button => button.disabled);
    buttons.forEach(button => { button.disabled = true; });
    try { return await action(); }
    finally {
      storageBusy = false;
      buttons.forEach((button,i) => { button.disabled = disabled[i]; });
    }
  }
  function refresh(selected = currentSelection) {
    let programs = [];
    try { programs = readPrograms(storage()); }
    catch { tell('Local storage unavailable; saved programs cannot be loaded'); }
    renderPrograms(programs, selected); // text-only options, no HTML parsing
    return programs;
  }
  async function choose(value) {
    resetAutoCheckpoint();
    const request = ++generation;
    if (pending) { pending = false; onLoadingChange(false); }
    if (value === 'custom:new') {
      // Keep the current source when creating a custom copy of a sample.
      controls(true);
      currentSelection = value;
      cleanSource = editor.value;
      notify();
      tell('Custom draft — name it and click Save');
      return;
    }
    if (value.startsWith('saved:') && librarySession) {
      pending = true;
      onLoadingChange(true);
      try {
        const {program,revision} = await librarySession.load(value.slice(6));
        if (request !== generation) return false;
        controls(true,program.name);
        loadedRevision = revision;
        edit(program.source);
        currentSelection = value;
        selector.value = value;
        notify();
        tell('Loaded “' + program.name + '” from this browser');
        return true;
      } catch (error) {
        if (request === generation) {
          selector.value = currentSelection;
          notify();
          tell('Cannot load program: ' + error.message);
        }
        return false;
      } finally {
        if (request === generation) { pending = false; onLoadingChange(false); }
      }
    }
    if (value.startsWith('saved:')) {
      const name = value.slice(6), program = refresh(currentSelection).find(p => p.name === name);
      if (!program) {
        tell('Saved program not found in this browser; editor contents preserved');
        return false;
      }
      selector.value = value;
      controls(true, name);
      loadedLocalRecord = program;
      edit(program.source);
      currentSelection = value;
      notify();
      tell('Loaded “' + name + '” from this browser');
      return;
    }
    pending = true;
    onLoadingChange(true);
    try {
      const sample = await loadSample(value);
      if (request !== generation) return false;
      selector.value = value;
      controls(false);
      edit(sample);
      currentSelection = value;
      notify();
      tell('Ready');
      return true;
    } catch (error) {
      if (request !== generation) return false;
      selector.value = currentSelection;
      notify();
      tell('Cannot load program: ' + error.message);
      return false;
    } finally {
      if (request === generation) { pending = false; onLoadingChange(false); }
    }
  }
  selector.addEventListener('change', async () => {
    const requested = selector.value;
    if (storageBusy) { selector.value = currentSelection; return; }
    // Revoke stale guest Wasm before a fetch without emitting source-loaded input.
    onSelectionStart();
    notify();
    if (isDirty() &&
        !window.confirm('This custom program has unsaved changes. Discard them?')) {
      cancelPending();
      selector.value = currentSelection;
      notify();
      return;
    }
    try { await choose(requested); }
    catch (error) { tell('Cannot load program: ' + error.message); selector.value = currentSelection; notify(); }
  });
  saveButton.addEventListener('click', async () => {
    if (!customMode || storageBusy) return;
    cancelPending();
    if (librarySession) {
      const candidate = nameInput.value.trim(), source = editor.value;
      const baseName = selectedName, baseRevision = loadedRevision;
      const originalName = nameInput.value;
      return storageAction(async () => {
        try {
          let kind = 'create', revision;
          if (candidate === baseName) {
            kind = 'replace'; revision = baseRevision;
          } else {
            const observed = await librarySession.refresh();
            if (observed.programs.some(p => p.name === candidate)) {
              if (!window.confirm('Overwrite the saved program “' + candidate + '”?')) return;
              kind = 'replace'; revision = observed.revision;
            }
          }
          const state = await librarySession.commit({kind,name:candidate,source,updatedAt:Date.now()},revision);
          selectedName = candidate;
          loadedRevision = state.revision;
          cleanSource = source;
          unsavedDraft = false;
          currentSelection = 'saved:' + candidate;
          observeLibrary(state,currentSelection);
          deleteButton.hidden = false;
          if (nameInput.value === originalName) nameInput.value = candidate;
          tell('Saved “' + candidate + '” locally' +
            (isDirty() ? '; newer editor changes remain unsaved' : ''));
        } catch (error) { tell('Save failed: ' + error.message + '; editor contents preserved'); }
      });
    }
    try {
      const candidate = nameInput.value.trim();
      const observed = localRecord(candidate);
      if (selectedName === candidate) requireLocalRecord(candidate, loadedLocalRecord);
      else if (observed && !window.confirm('Overwrite the saved program “' + candidate + '”?')) return;
      requireLocalRecord(candidate, observed);
      const all = saveProgram(storage(), nameInput.value, editor.value);
      selectedName = nameInput.value.trim();
      cleanSource = editor.value;
      currentSelection = 'saved:' + selectedName;
      refresh(currentSelection);
      controls(true, selectedName);
      loadedLocalRecord = all.find(p => p.name === selectedName) ?? null;
      tell('Saved “' + selectedName + '” locally (' + all.length + ' programs)');
    } catch (error) { tell('Save failed: ' + error.message); }
  });
  deleteButton.addEventListener('click', async () => {
    if (storageBusy || !selectedName || !window.confirm('Delete local program “' + selectedName + '”?')) return;
    cancelPending();
    if (librarySession) {
      const name = selectedName, revision = loadedRevision;
      return storageAction(async () => {
        try {
          const state = await librarySession.commit({kind:'delete',name},revision);
          currentSelection = 'custom:new';
          // Preserve a replacement name typed while deletion was pending.
          // The deleted record's original name may be cleared, but a new
          // name is unsaved editor input, just like newly typed source.
          const draftName = nameInput.value !== name ? nameInput.value : '';
          controls(true);
          nameInput.value = draftName;
          cleanSource = editor.value;
          unsavedDraft = true;
          observeLibrary(state,currentSelection);
          tell('Saved program deleted; current code remains in the editor');
        } catch (error) { tell('Delete failed: ' + error.message + '; editor contents preserved'); }
      });
    }
    try {
      requireLocalRecord(selectedName, loadedLocalRecord);
      deleteProgram(storage(), selectedName);
      refresh('custom:new');
      controls(true);
      currentSelection = 'custom:new';
      cleanSource = editor.value;
      unsavedDraft = true; // deleting the last saved copy must not mark the draft clean
      tell('Saved program deleted; current code remains in the editor');
    } catch (error) { tell('Delete failed: ' + error.message); }
  });
  if (exportButton) exportButton.addEventListener('click', async () => {
    if (storageBusy) return;
    try {
      const blob = new Blob([librarySession ? await librarySession.exportBackup() : exportPrograms(storage())], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'atto-programs-backup.json';
        link.click();
      } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
      tell('Saved program backup exported to JSON');
    } catch (error) { tell('Backup failed: ' + error.message); }
  });
  if (importButton && importFile) {
    importButton.addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', async () => {
      const file = importFile.files?.[0];
      if (!file || storageBusy) return;
      if (librarySession) {
        return storageAction(async () => {
          try {
            if (file.size > MAX_BACKUP_BYTES) throw new Error('Backup exceeds 512 KiB');
            const json = await file.text();
            const incoming = decodeBackup(json);
            const observed = await librarySession.refresh();
            const names = new Set(observed.programs.map(p=>p.name));
            const collisions = incoming.filter(p=>names.has(p.name)).length;
            if (collisions && !window.confirm('Imported names already exist. Overwrite those programs?')) return;
            const state = await librarySession.commit({kind:'import',backup:json,onConflict:collisions?'replace':'reject'},observed.revision);
            observeLibrary(state);
            tell('Imported ' + incoming.length + ' program(s); ' + collisions + ' name conflict(s)');
          } catch (error) { tell('Import failed: ' + error.message); }
          finally { importFile.value = ''; }
        });
      }
      try {
        if (file.size > MAX_BACKUP_BYTES) throw new Error('Backup exceeds 512 KiB');
        const json = await file.text();
        let result;
        try { result = importPrograms(storage(), json); }
        catch (error) {
          if (!String(error.message).startsWith('Import conflict:') ||
              !window.confirm('Imported names already exist. Overwrite those programs?')) throw error;
          result = importPrograms(storage(), json, {onConflict: 'replace'});
        }
        refresh();
        tell('Imported ' + result.imported + ' program(s); ' + result.conflicts + ' name conflict(s)');
      } catch (error) { tell('Import failed: ' + error.message); }
      finally { importFile.value = ''; }
    });
  }
  // Experimental recovery UI. Automatic writes require a separate session opt-in;
  // opening, restoring and switching never create checkpoints by themselves.
  let closeRecovery=()=>{}, recoveryAttached=false;
  function attachDraftRecovery(draftRecovery) {
    if(recoveryAttached)throw Error('Draft recovery is already attached');
    recoveryAttached=true;
    const {library,list,checkpointButton,restoreButton,discardButton,refreshButton,recoveryStatus,
      makeId=()=>crypto.randomUUID(),now=()=>Date.now(),autoCheckbox=null,
      autoDelayMs=1000,autoMaxWaitMs=5000,clock=()=>performance.now(),
      setTimer=(fn,ms)=>setTimeout(fn,ms),clearTimer=id=>clearTimeout(id)}=draftRecovery;
    let observed=null,busy=false,closed=false;
    let timer=null,firstInput=null,autoEpoch=0,owned=null,queued=false;
    const cadenceValid=Number.isInteger(autoDelayMs)&&autoDelayMs>=250&&autoDelayMs<=5000&&
      Number.isInteger(autoMaxWaitMs)&&autoMaxWaitMs>=autoDelayMs&&autoMaxWaitMs<=15000;
    if(autoCheckbox){autoCheckbox.checked=false;autoCheckbox.disabled=!cadenceValid;}
    const tellRecovery=message=>{if(!closed)recoveryStatus.textContent=message;};
    const updateControls=()=>{
      const selected=observed?.drafts.some(d=>d.id===list.value);
      list.disabled=refreshButton.disabled=checkpointButton.disabled=busy||closed;
      restoreButton.disabled=discardButton.disabled=busy||closed||!selected;
    };
    const render=state=>{
      if(closed)return;
      const previous=list.value;
      observed=state;
      list.replaceChildren(...state.drafts.map(d=>new Option(
        (d.name.trim()||'Untitled draft')+' · '+new Date(d.updatedAt).toLocaleString(),d.id)));
      // A refreshed or removed selection never silently targets another draft.
      list.value=state.drafts.some(d=>d.id===previous)?previous:'';
      updateControls();
    };
    const attempt=async action=>{
      if(busy||closed)return;
      busy=true;updateControls();
      try{await action();}
      catch(error){tellRecovery('Draft recovery: '+error.message);}
      finally{busy=false;updateControls();if(queued)armAuto();}
    };
    const editable=()=>!storageBusy&&!pending&&!editor.readOnly&&!selector.disabled;
    const selectedDraft=()=>{
      const draft=observed?.drafts.find(d=>d.id===list.value);
      if(!draft)throw Error('Select a checkpoint first');
      return {draft,revision:observed.revision};
    };
    const refresh=()=>attempt(async()=>{
      render(await library.readDrafts());
      tellRecovery(observed?.drafts.length+' recoverable draft(s)');
    });
    const checkpoint=()=>attempt(async()=>{
      if(!editable())throw Error('Wait for the current editor operation');
      const draft={id:makeId(),name:customMode?nameInput.value:'',source:editor.value,updatedAt:now()};
      const intent=editorIntent,selection=currentSelection,request=generation;
      // Each explicit checkpoint is a fresh copy, never an overwrite of a peer.
      // Read current revision once; never retry a rejected mutation implicitly.
      const snapshot=await library.readDrafts();
      if(closed)return;
      if(snapshot.drafts.some(d=>d.id===draft.id))throw Error('Checkpoint identifier already exists; try again');
      render(await library.checkpointDraft(draft,snapshot.revision));
      tellRecovery(editorIntent===intent&&currentSelection===selection&&generation===request&&
        editor.value===draft.source&&(customMode?nameInput.value:'')===draft.name
        ? 'Draft checkpoint saved locally'
        : 'Draft checkpoint saved; newer editor changes remain uncheckpointed');
    });
    const restore=()=>attempt(async()=>{
      if(!editable())throw Error('Wait for the current editor operation');
      const {draft,revision}=selectedDraft();
      const before={source:editor.value,name:nameInput.value,generation,intent:editorIntent,selection:currentSelection};
      if(!window.confirm('Restore this checkpoint into the editor? Current editor contents will be replaced.'))return;
      const fresh=await library.readDrafts();
      if(closed)return;
      const current=fresh.drafts.find(d=>d.id===draft.id);
      if(fresh.revision!==revision||!current||current.name!==draft.name||current.source!==draft.source||current.updatedAt!==draft.updatedAt){
        render(fresh);
        throw Error('Checkpoint list changed; select and confirm again');
      }
      if(!editable()||before.source!==editor.value||before.name!==nameInput.value||
          before.generation!==generation||before.intent!==editorIntent||before.selection!==currentSelection)
        throw Error('Editor changed during recovery; current contents preserved');
      resetAutoCheckpoint();
      onSelectionStart();
      ++generation;
      controls(true);
      currentSelection=selector.value='custom:new';
      edit(draft.source);
      nameInput.value=draft.name;
      unsavedDraft=true;
      notify();
      tellRecovery('Checkpoint restored as an unsaved copy; stored checkpoint retained');
    });
    const discard=()=>attempt(async()=>{
      const {draft,revision}=selectedDraft();
      if(!window.confirm('Discard this stored checkpoint? The editor will not be changed.'))return;
      if(closed)return;
      render(await library.discardDraft(draft.id,revision));
      tellRecovery('Stored checkpoint discarded; editor contents preserved');
    });
    // Auto checkpoints are a per-editor opt-in, with one owned slot per
    // selection epoch. Never adopt a recovered/peer slot or evict records.
    const enabled=()=>Boolean(autoCheckbox?.checked)&&cadenceValid&&!closed;
    const dirty=()=>customMode&&(isDirty()||nameInput.value!==(selectedName??''));
    const cancelTimer=()=>{if(timer!==null){clearTimer(timer);timer=null;}};
    resetAutoCheckpoint=()=>{
      ++autoEpoch;cancelTimer();firstInput=null;queued=false;owned=null;
    };
    const pauseAuto=message=>{
      if(autoCheckbox)autoCheckbox.checked=false;
      resetAutoCheckpoint();tellRecovery(message);
    };
    function armAuto(){
      cancelTimer();
      if(!enabled()||!queued||busy)return;
      const elapsed=Math.max(0,clock()-firstInput);
      timer=setTimer(()=>{timer=null;void flushAuto();},
        Math.max(0,Math.min(autoDelayMs,autoMaxWaitMs-elapsed)));
    }
    queueAutoCheckpoint=()=>{
      if(!enabled()||!customMode)return;
      if(!queued)firstInput=clock();
      queued=true;armAuto();
    };
    async function flushAuto(){
      if(!enabled()||!queued||busy)return;
      queued=false;firstInput=null;
      if(!dirty())return;
      if(!editable()){
        tellRecovery('Automatic checkpoint deferred; edit again or checkpoint manually when ready');
        return;
      }
      const epoch=autoEpoch,intent=editorIntent,previous=owned;
      const draft={id:previous?.id??makeId(),name:nameInput.value,source:editor.value,updatedAt:now()};
      await attempt(async()=>{
        try{
          const snapshot=await library.readDrafts();
          if(!enabled()||epoch!==autoEpoch)return;
          const existing=snapshot.drafts.find(d=>d.id===draft.id);
          if(previous ? !existing||existing.source!==previous.source||existing.name!==previous.name||
              existing.updatedAt!==previous.updatedAt : Boolean(existing))
            throw Error('Automatic checkpoint slot changed or disappeared');
          // A transition or opt-out during the read cannot submit a write.
          const next=await library.checkpointDraft(draft,snapshot.revision);
          if(closed)return;
          render(next);
          if(!enabled()||epoch!==autoEpoch)return;
          owned=draft;
          tellRecovery(editorIntent===intent&&editor.value===draft.source&&nameInput.value===draft.name
            ? 'Automatic draft checkpoint saved locally'
            : 'Automatic checkpoint saved; newer edits remain uncheckpointed');
        }catch(error){
          if(enabled()&&epoch===autoEpoch)
            pauseAuto('Automatic checkpoints paused: '+error.message+'; editor contents preserved');
        }
      });
    }
    const toggleAuto=()=>{
      resetAutoCheckpoint();
      if(enabled()){
        tellRecovery('Automatic checkpoints enabled for this editor session');
        if(dirty())queueAutoCheckpoint();
      }else tellRecovery('Automatic checkpoints disabled; existing checkpoints retained');
    };
    const handlers=[[list,'change',updateControls],[refreshButton,'click',refresh],
      [checkpointButton,'click',checkpoint],[restoreButton,'click',restore],[discardButton,'click',discard]];
    if(autoCheckbox)handlers.push([autoCheckbox,'change',toggleAuto]);
    handlers.forEach(([element,event,handler])=>element.addEventListener(event,handler));
    closeRecovery=()=>{
      closed=true;
      resetAutoCheckpoint();
      if(autoCheckbox){autoCheckbox.checked=false;autoCheckbox.disabled=true;}
      handlers.forEach(([element,event,handler])=>element.removeEventListener(event,handler));
      updateControls();
    };
    updateControls();
    void refresh();
  }
  if(draftRecovery)attachDraftRecovery(draftRecovery);
  if (librarySession) {
    void librarySession.refresh().then(state=>observeLibrary(state)).catch(error=>tell('Program library unavailable: ' + error.message));
  } else refresh();
  return {
    attachDraftRecovery,
    close() { closeRecovery(); unsubscribe?.(); },
    async initialize(sharedCode = null, initialSample = 'hello') {
      resetAutoCheckpoint();
      if (sharedCode !== null) {
        cancelPending();
        ++generation;
        selector.value = 'custom:new';
        currentSelection = 'custom:new';
        controls(true);
        edit(sharedCode);
        notify();
        return;
      }
      if (initialSample === 'custom:new') {
        cancelPending();
        ++generation;
        selector.value = 'custom:new';
        currentSelection = 'custom:new';
        controls(true);
        edit('pub fnc main(): int { return 0; }\n');
        notify();
        tell('Custom draft — name it and click Save');
        return;
      }
      return await choose(initialSample);
    }
  };
}

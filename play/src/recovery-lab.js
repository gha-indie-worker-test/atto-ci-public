// Source-only recovery lab. No database is opened before explicit consent.
import { attachDraftRecovery } from './app.js';
import { openProgramLibrary } from './program-library-idb.js';

const panel=document.querySelector('#draft-recovery-lab');
const get=id=>panel.querySelector('#'+id);
const enable=get('recovery-enable'), recoveryStatus=get('recovery-lab-status');
let library=null,detach=null,retired=false;
enable.addEventListener('click',async()=>{
  if(library||enable.disabled||retired)return;
  enable.disabled=true;
  recoveryStatus.textContent='Opening isolated local draft storage…';
  let opened;
  try{
    // This database is deliberately separate from both the legacy saved
    // library and its future migration target. No legacy source is imported.
    opened=await openProgramLibrary({name:'atto.playground.recovery-lab.v1'});
    if(retired){opened.close();return;}
    detach=attachDraftRecovery({library:opened,list:get('recovery-list'),
      checkpointButton:get('recovery-checkpoint'),restoreButton:get('recovery-restore'),
      discardButton:get('recovery-discard'),refreshButton:get('recovery-refresh'),
      autoCheckbox:get('recovery-auto'),recoveryStatus});
    library=opened;
    enable.hidden=true;
    get('recovery-controls').hidden=false;
  }catch(error){
    opened?.close();
    if(!retired){
      recoveryStatus.textContent='Local draft recovery unavailable: '+String(error?.message||error);
      enable.disabled=false;
    }
  }
});
window.addEventListener('pagehide',event=>{
  if(event.persisted)return;
  retired=true;
  detach?.();
  library?.close();
});

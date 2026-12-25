// Local-only lab launcher; the staged public bundle never includes this file.
import {createServer} from 'node:http';
import {readFile,realpath} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ASSETS} from '../../.github/scripts/package-playground.mjs';

export function renderRecoveryLab(html){
  const script='<script type="module" src="/play/src/app.js"></script>';
  const anchor='    <div class="bottom">';
  if(html.split(script).length!==2||html.split(anchor).length!==2)
    throw Error('Recovery lab anchors changed');
  const panel=`    <section class="footnote" id="draft-recovery-lab" aria-labelledby="recovery-title">
      <h2 id="recovery-title">Experimental local draft recovery</h2>
      <p>Checkpoints stay in this browser on this local origin. This lab uses a separate database, does not migrate saved programs, and does not automatically execute restored source. Closing or clearing browser storage may lose uncheckpointed edits.</p>
      <button type="button" id="recovery-enable">Enable local draft recovery</button>
      <div id="recovery-controls" hidden>
        <label for="recovery-list">Stored drafts</label>
        <select id="recovery-list" aria-label="Stored drafts" disabled></select>
        <button type="button" id="recovery-refresh" disabled>Refresh</button>
        <button type="button" id="recovery-checkpoint" disabled>Create checkpoint</button>
        <button type="button" id="recovery-restore" disabled>Restore</button>
        <button type="button" id="recovery-discard" disabled>Discard checkpoint</button>
        <label><input type="checkbox" id="recovery-auto" autocomplete="off" disabled> Automatic checkpoints for this session</label>
        <p>Up to eight drafts, 64 KiB of source each. Restore creates an unsaved copy; discard removes only the stored checkpoint. Automatic writes are off until you opt in.</p>
      </div>
      <p id="recovery-lab-status" role="status" aria-live="polite">Recovery is disabled.</p>
    </section>
`;
  return html.replace(script,'<script type="module" src="/play/src/recovery-lab.js"></script>')
    .replace('id="enable-recovery"', 'id="enable-recovery" disabled')
    .replace(anchor,panel+anchor);
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  const allowed=new Set([...ASSETS,'src/program-library-idb.js','src/recovery-lab.js']);
  const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
    '.js':'text/javascript; charset=utf-8','.wasm':'application/wasm','.json':'application/json',
    '.atto':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8'};
  const port=4173,host='127.0.0.1:'+port;
  createServer(async(req,res)=>{
    try{
      if(req.method!=='GET'||req.headers.host!==host)throw Error('Not available');
      const url=new URL(req.url,'http://'+host);
      if(url.origin!=='http://'+host||!url.pathname.startsWith('/play/'))throw Error('Not available');
      const name=decodeURIComponent(url.pathname.slice('/play/'.length))||'index.html';
      const asset=name.endsWith('/')?name+'index.html':name;
      if(!allowed.has(asset))throw Error('Not available');
      const file=await realpath(resolve(root,asset));
      if(!file.startsWith(root+sep))throw Error('Not available');
      let bytes=await readFile(file);
      if(asset==='index.html'&&url.searchParams.get('recovery-lab')==='1')
        bytes=renderRecoveryLab(bytes.toString('utf8'));
      res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(bytes);
    }catch{res.writeHead(404);res.end('Not found');}
  }).listen(port,'127.0.0.1',()=>console.log('Local recovery lab: http://'+host+'/play/?create=1&recovery-lab=1'));
}

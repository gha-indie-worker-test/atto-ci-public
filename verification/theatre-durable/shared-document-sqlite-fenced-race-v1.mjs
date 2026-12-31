// Host SQLite witness, not Atto guest execution or a production provider.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const open=path=>{const db=new DatabaseSync(path);db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');return db};
function transact(db,cmd){
 db.exec('BEGIN IMMEDIATE');
 try {
  const doc=db.prepare('SELECT * FROM doc WHERE id=1').get();
  let result;
  if(cmd.e!==doc.epoch||cmd.g!==doc.generation)result=['fenced'];
  else if(cmd.kind==='rotate'){
   if(doc.generation>=1000||(cmd.move&&doc.epoch>=1000))result=['exhausted'];
   else {db.prepare('UPDATE doc SET epoch=?,generation=? WHERE id=1').run(doc.epoch+Number(cmd.move),doc.generation+1);result=['rotated'];}
  }else{
   const old=db.prepare('SELECT * FROM receipt WHERE producer=? AND seq=?').get(cmd.p,cmd.n);
   if(old)result=old.base===cmd.base&&old.payload===cmd.payload?['duplicate',old.revision]:['conflict'];
   else {
    const producer=db.prepare('SELECT seq FROM producer WHERE id=?').get(cmd.p);
    if(!producer||cmd.n!==producer.seq+1||cmd.base!==doc.revision||doc.revision>=1000)result=['rejected'];
    else {
     const rev=doc.revision+1;
     db.prepare('UPDATE doc SET revision=?,body=? WHERE id=1').run(rev,doc.body+cmd.payload);
     db.prepare('UPDATE producer SET seq=? WHERE id=?').run(cmd.n,cmd.p);
     db.prepare('INSERT INTO receipt VALUES(?,?,?,?,?)').run(cmd.p,cmd.n,cmd.base,cmd.payload,rev);
     db.prepare('INSERT INTO journal VALUES(?,?,?,?)').run(rev,cmd.p,cmd.n,cmd.payload);
     db.prepare('INSERT INTO outbox VALUES(?,?,?)').run(rev,cmd.p,cmd.payload);
     result=['committed',rev];
    }
   }
  }
  db.exec('COMMIT');return result;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
if(process.argv[2]==='child'){
 const db=open(process.argv[3]);
 process.once('message',cmd=>{try{const result=transact(db,cmd);db.close();process.send({result},()=>process.disconnect());}catch(e){console.error(e);process.exit(1);}});
 process.send({ready:true});
}else{
 const dir=mkdtempSync(join(tmpdir(),'atto-document-race-'));
 let checks=0;
 const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
 const path=join(dir,'doc.sqlite');
 const db=open(path);
 const write=(p,n,base,payload,e=1,g=1)=>({kind:'write',p,n,base,payload,e,g});
 const rotate=(e,g,move)=>({kind:'rotate',e,g,move});
 async function race(commands){
  const children=[];
  try{
   const participants=commands.map(cmd=>{
    const child=fork(fileURLToPath(import.meta.url),['child',path],{execArgv:['--experimental-sqlite'],stdio:['ignore','ignore','inherit','ipc']});children.push(child);
    let readyResolve,readyReject,doneResolve,doneReject,result;
    const ready=new Promise((r,j)=>{readyResolve=r;readyReject=j});
    const done=new Promise((r,j)=>{doneResolve=r;doneReject=j});
    // Attach rejection handlers immediately, including before barrier release.
    ready.catch(()=>{});done.catch(()=>{});
    child.on('message',m=>{if(m.ready===true)readyResolve();else if(Array.isArray(m.result))result=m.result;});
    child.once('error',e=>{readyReject(e);doneReject(e)});
    child.once('exit',(code,signal)=>{if(code===0&&result)doneResolve(result);else{const e=Error('child failure '+code+'/'+signal);readyReject(e);doneReject(e)}});
    return {child,ready,done,cmd};
   });
   await Promise.all(participants.map(x=>x.ready));
   for(const x of participants)x.child.send(x.cmd);
   return await Promise.all(participants.map(x=>x.done));
  }finally{for(const c of children)if(c.exitCode===null&&c.signalCode===null)c.kill('SIGKILL');}
 }
 function inspect(expected){
  const doc=db.prepare('SELECT revision,body,epoch,generation FROM doc').get();
  eq([doc.revision,doc.body,doc.epoch,doc.generation],expected);
  const rows=db.prepare('SELECT revision,producer,seq,payload FROM journal ORDER BY revision').all();
  eq(rows.length,doc.revision);eq(rows.map(x=>x.payload).join(''),doc.body);
  eq(rows.map(x=>x.revision),Array.from({length:doc.revision},(_,i)=>i+1));
  eq(db.prepare('SELECT count(*) AS n FROM receipt').get().n,doc.revision);
  eq(db.prepare('SELECT count(*) AS n FROM outbox').get().n,doc.revision);
  eq(db.prepare('SELECT count(*) AS n FROM journal j JOIN receipt r USING(revision,producer,seq,payload) JOIN outbox o USING(revision,producer,payload) WHERE r.base=j.revision-1').get().n,doc.revision);
  eq(db.prepare('SELECT seq FROM producer ORDER BY id').all().map(x=>x.seq),['a','b'].map(p=>rows.filter(x=>x.producer===p).length));
  eq(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }
 try {
  db.exec(`PRAGMA journal_mode=WAL;
   CREATE TABLE doc(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,body TEXT NOT NULL,epoch INTEGER NOT NULL,generation INTEGER NOT NULL);
   CREATE TABLE producer(id TEXT PRIMARY KEY,seq INTEGER NOT NULL);
   CREATE TABLE receipt(producer TEXT,seq INTEGER,base INTEGER NOT NULL,payload TEXT NOT NULL,revision INTEGER NOT NULL UNIQUE,PRIMARY KEY(producer,seq));
   CREATE TABLE journal(revision INTEGER PRIMARY KEY,producer TEXT NOT NULL,seq INTEGER NOT NULL,payload TEXT NOT NULL,UNIQUE(producer,seq));
   CREATE TABLE outbox(revision INTEGER PRIMARY KEY,producer TEXT NOT NULL,payload TEXT NOT NULL);
   INSERT INTO doc VALUES(1,0,'',1,1);INSERT INTO producer VALUES('a',0),('b',0);`);
  // Repeated same-revision races: exactly one commit, the loser can rebase.
  let body='',rev=0,seq={a:0,b:0};
  for(let i=0;i<8;i++){
   const cmds=[write('a',seq.a+1,rev,'A'),write('b',seq.b+1,rev,'B')];
   const r=await race(cmds);eq(r.map(x=>x[0]).sort(),['committed','rejected']);
   const w=cmds[r.findIndex(x=>x[0]==='committed')];rev++;seq[w.p]++;body+=w.payload;inspect([rev,body,1,1]);
   const l=cmds.find(x=>x.p!==w.p);eq(transact(db,{...l,base:rev}),['committed',rev+1]);rev++;seq[l.p]++;body+=l.payload;inspect([rev,body,1,1]);
  }
  // Same identity simultaneous retry, and same identity conflicting bytes.
  let cmd=write('a',seq.a+1,rev,'D');
  let r=await race([cmd,cmd]);eq(r.map(x=>x[0]).sort(),['committed','duplicate']);rev++;seq.a++;body+='D';eq(r.map(x=>x[1]),[rev,rev]);inspect([rev,body,1,1]);
  cmd=write('b',seq.b+1,rev,'X');const alt={...cmd,payload:'Y'};
  r=await race([cmd,alt]);eq(r.map(x=>x[0]).sort(),['committed','conflict']);const winning=[cmd,alt][r.findIndex(x=>x[0]==='committed')];rev++;seq.b++;body+=winning.payload;inspect([rev,body,1,1]);
  // Rotation competes with an old generation write; both legal serial orders accepted.
  cmd=write('a',seq.a+1,rev,'R');r=await race([cmd,rotate(1,1,false)]);eq(r[1],['rotated']);eq(['committed','fenced'].includes(r[0][0]),true);
  if(r[0][0]==='committed'){rev++;seq.a++;body+='R';}
  inspect([rev,body,1,2]);eq(transact(db,cmd),['fenced']);
  const resumed={...cmd,g:2};const actual=transact(db,resumed);eq(actual,r[0][0]==='committed'?['duplicate',rev]:['committed',rev+1]);if(actual[0]==='committed'){rev++;seq.a++;body+='R';}inspect([rev,body,1,2]);
  eq(transact(db,rotate(1,2,true)),['rotated']);inspect([rev,body,2,3]);
  eq(transact(db,{...resumed,e:1,g:3}),['fenced']);eq(transact(db,{...resumed,e:2,g:2}),['fenced']);eq(transact(db,{...resumed,e:2,g:3}),['duplicate',rev]);inspect([rev,body,2,3]);
  console.log('DOCUMENT_FENCED_RACE_HOST_PASS|checks='+checks+'|guest_atto=0');
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
}

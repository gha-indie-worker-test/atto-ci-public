// Host-only SQLite reference: one document, two trusted producers, no guest ABI.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const open = path => {
  const d = new DatabaseSync(path);
  d.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;');
  return d;
};
function apply(path,p,n,base,payload,window) {
  const d=open(path);
  d.exec('BEGIN IMMEDIATE');
  try {
    const old=d.prepare('SELECT base,payload,revision FROM receipt WHERE producer=? AND seq=?').get(p,n);
    if(old){
      const result=old.base===base&&old.payload===payload?['duplicate',old.revision]:['conflict'];
      d.exec('ROLLBACK');return result;
    }
    const a=d.prepare('SELECT seq FROM producer WHERE id=?').get(p);
    const doc=d.prepare('SELECT revision,body FROM document WHERE id=1').get();
    if(!a||n!==a.seq+1||base!==doc.revision||doc.revision>=1000){
      d.exec('ROLLBACK');return ['rejected'];
    }
    const rev=doc.revision+1;
    d.prepare('UPDATE document SET revision=?,body=? WHERE id=1').run(rev,doc.body+payload);
    d.prepare('INSERT INTO receipt VALUES(?,?,?,?,?)').run(p,n,base,payload,rev);
    d.prepare('INSERT INTO journal VALUES(?,?,?,?)').run(rev,p,n,payload);
    d.prepare('UPDATE producer SET seq=? WHERE id=?').run(n,p);
    if(window==='before') process.kill(process.pid,'SIGKILL');
    d.exec('COMMIT');
    if(window==='after') process.kill(process.pid,'SIGKILL');
    return ['committed',rev];
  } finally {d.close();}
}
if(process.argv[2]==='child'){
  const [, , ,path,p,n,b,payload,window]=process.argv;
  console.log(JSON.stringify(apply(path,p,Number(n),Number(b),payload,window)));
}else{
  const dir=mkdtempSync(join(tmpdir(),'atto-doc-crash-'));
  try {
    const path=join(dir,'doc.sqlite'),d=open(path);
    d.exec(`
      CREATE TABLE document(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,body TEXT NOT NULL);
      CREATE TABLE producer(id TEXT PRIMARY KEY,seq INTEGER NOT NULL);
      CREATE TABLE receipt(producer TEXT NOT NULL,seq INTEGER NOT NULL,base INTEGER NOT NULL,payload TEXT NOT NULL,revision INTEGER NOT NULL UNIQUE,PRIMARY KEY(producer,seq));
      CREATE TABLE journal(revision INTEGER PRIMARY KEY,producer TEXT NOT NULL,seq INTEGER NOT NULL,payload TEXT NOT NULL,UNIQUE(producer,seq));
      INSERT INTO document VALUES(1,0,'');
      INSERT INTO producer VALUES('a',0),('b',0);
    `);d.close();
    let checks=0;
    const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
    const call=(p,n,b,payload,w='normal')=>{
      const x=spawnSync(process.execPath,['--experimental-sqlite',fileURLToPath(import.meta.url),'child',path,p,String(n),String(b),payload,w],{encoding:'utf8',timeout:10000});
      if(w!=='normal'){eq(x.signal,'SIGKILL');return}
      eq(x.status,0);return JSON.parse(x.stdout);
    };
    const inspect=(revision,body,a,b)=>{
      const db=open(path);
      try{
        const doc=db.prepare('SELECT revision,body FROM document WHERE id=1').get();
        eq([doc.revision,doc.body],[revision,body]);
        eq(db.prepare('SELECT seq FROM producer ORDER BY id').all().map(x=>x.seq),[a,b]);
        eq(db.prepare('SELECT count(*) AS n FROM receipt').get().n,revision);
        eq(db.prepare('SELECT count(*) AS n FROM journal').get().n,revision);
        eq(db.prepare('SELECT payload FROM journal ORDER BY revision').all().map(x=>x.payload).join(''),body);
        eq(db.prepare('SELECT count(*) AS n FROM receipt r JOIN journal j ON r.revision=j.revision AND r.producer=j.producer AND r.seq=j.seq AND r.payload=j.payload WHERE r.base=r.revision-1').get().n,revision);
        eq(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      }finally{db.close()}
    };
    call('a',1,0,'A','before');inspect(0,'',0,0);
    call('a',1,0,'A','after');inspect(1,'A',1,0);
    eq(call('a',1,0,'A'),['duplicate',1]);inspect(1,'A',1,0);
    eq(call('a',1,0,'X'),['conflict']);
    eq(call('a',1,1,'A'),['conflict']);
    eq(call('b',1,0,'B'),['rejected']);
    eq(call('b',2,1,'B'),['rejected']);inspect(1,'A',1,0);
    eq(call('b',1,1,'B'),['committed',2]);inspect(2,'AB',1,1);
    call('a',2,2,'C','before');inspect(2,'AB',1,1);
    call('a',2,2,'C','after');inspect(3,'ABC',2,1);
    eq(call('a',2,2,'C'),['duplicate',3]);
    eq(call('b',2,3,'D'),['committed',4]);inspect(4,'ABCD',2,2);
    console.log('DOCUMENT_SQLITE_HOST_PASS|checks='+checks+'|guest_atto=0');
  }finally{rmSync(dir,{recursive:true,force:true})}
}

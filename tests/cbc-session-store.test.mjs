import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sessionStore} from '../verification/cbc-session-store.mjs';

const m={actor:77n,incarnation:3n,operation:97n,epoch:(1n<<64n)-1n};
const old={...m,epoch:m.epoch-1n};
if(process.argv[2]==='worker'){
  const db=sessionStore(process.argv[3]);
  process.once('message',op=>{
    const won=op==='recover'?db.recover(m):
      op==='old-commit'?db.settle({...old,decision:'commit'}):
      db.settle({...m,decision:op});
    // Durable update without graceful close or application-level ACK.
    process.exit(won?0:2);
  });
  process.send('ready');
} else {
  // All connections must be open before any worker attempts its write.
  async function race(path,ops) {
    const children=[];
    try {
      const exits=ops.map(op=>{
        const child=fork(fileURLToPath(import.meta.url),['worker',path],{timeout:15000});
        children.push(child);
        return new Promise((resolve,reject)=>{
          child.once('error',reject);
          child.once('exit',code=>[0,2].includes(code)?resolve(code===0?op:null):
            reject(new Error('child '+code)));
        });
      });
      const ready=children.map((child,i)=>Promise.race([
        new Promise(resolve=>child.once('message',resolve)),
        exits[i].then(()=>{throw Error('early exit');})
      ]));
      for(const msg of await Promise.all(ready)) assert.equal(msg,'ready');
      children.forEach((child,i)=>child.send(ops[i]));
      return (await Promise.all(exits)).filter(Boolean);
    } finally {
      for(const child of children) if(child.exitCode===null) child.kill();
    }
  }

  test('separate processes contend for a durable fenced decision',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'atto-cbc-')), path=join(dir,'store.db');
    try {
      const db=sessionStore(path);
      try {
        assert.ok(db.admit(old));
        assert.ok(db.recover(m));
        assert.equal(db.recover(old),false);
        assert.equal(db.settle({...old,decision:'commit'}),false);
        assert.equal(db.settle({...m,incarnation:2n,decision:'abort'}),false);
        assert.throws(()=>db.recover({...m,epoch:m.epoch+1n}),RangeError);
      } finally {db.close();}
      const winners=await race(path,Array.from({length:8},(_,i)=>i%2?'commit':'abort'));
      assert.equal(winners.length,1);
      const reopened=sessionStore(path);
      try {
        assert.equal(reopened.decision(m),winners[0]);
        assert.equal(reopened.admit(m),false);
        assert.equal(reopened.settle({...m,decision:'abort'}),false);
        assert.equal(reopened.settle({...m,decision:'commit'}),false);
        assert.ok(reopened.admit({...m,incarnation:4n}));
      } finally {reopened.close();}
    } finally {rmSync(dir,{recursive:true,force:true});}
  });

  test('recovery and old-epoch settlement have one serialization order',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'atto-cbc-')), path=join(dir,'store.db');
    try {
      const db=sessionStore(path);
      try {assert.ok(db.admit(old));} finally {db.close();}
      const winners=await race(path,['old-commit','recover']);
      assert.equal(winners.length,1);
      const reopened=sessionStore(path);
      try {
        assert.equal(reopened.settle({...old,decision:'commit'}),false);
        assert.equal(reopened.recover(m),false);
        const recovered=winners[0]==='recover';
        assert.equal(reopened.decision(m),recovered?null:'commit');
        assert.equal(reopened.settle({...m,decision:'abort'}),recovered);
        assert.equal(reopened.decision(m),recovered?'abort':'commit');
      } finally {reopened.close();}
    } finally {rmSync(dir,{recursive:true,force:true});}
  });
}

// Single authoritative SQLite WAL store for a Proxy settlement reference.
// Unsigned 64-bit IDs use fixed-width hex strings with binary ordering.
import {DatabaseSync} from 'node:sqlite';
function word(v) {
  if (typeof v!=='bigint' || v<0n || v>=(1n<<64n)) throw new RangeError('invalid u64');
  return v.toString(16).padStart(16,'0');
}
const key=({actor,incarnation,operation})=>[actor,incarnation,operation].map(word);
export function sessionStore(path) {
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS receipts (
      actor TEXT NOT NULL, incarnation TEXT NOT NULL, operation TEXT NOT NULL,
      epoch TEXT NOT NULL, decision TEXT CHECK(decision IN ('commit','abort')),
      PRIMARY KEY(actor,incarnation,operation)
    ) STRICT;`);
  const insert=db.prepare('INSERT INTO receipts VALUES(?,?,?,?,NULL) ON CONFLICT DO NOTHING');
  const id='actor=? AND incarnation=? AND operation=?';
  const advance=db.prepare('UPDATE receipts SET epoch=? WHERE '+id+' AND decision IS NULL AND epoch<?');
  const settle=db.prepare('UPDATE receipts SET decision=? WHERE '+id+' AND epoch=? AND decision IS NULL');
  const read=db.prepare('SELECT decision FROM receipts WHERE '+id);
  return {
    admit(m){return insert.run(...key(m),word(m.epoch)).changes===1;},
    recover(m){const e=word(m.epoch);return advance.run(e,...key(m),e).changes===1;},
    settle(m){
      const d=m.decision;
      if(d!=='commit' && d!=='abort')return false;
      return settle.run(d,...key(m),word(m.epoch)).changes===1;
    },
    decision(m){return read.get(...key(m))?.decision;},
    close(){db.close();}
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
function step(s,op) {
 if(s==='open'&&op==='execute')return 'open';
 if(s==='open'&&op==='commit')return 'committed';
 if(s==='open'&&op==='rollback')return 'rolledback';
 return null;
}
test('closed transition table and disposition',()=>{
 const expected={open:['open','committed','rolledback'],committed:[null,null,null],rolledback:[null,null,null]};
 for(const s of Object.keys(expected)) for(const [i,op] of ['execute','commit','rollback'].entries()) assert.equal(step(s,op),expected[s][i]);
});
test('all length-four traces exclude terminal reuse',()=>{
 const ops=['execute','commit','rollback'];
 let n=0;
 function walk(s,depth){if(!depth){n++;return;}for(const op of ops){const next=step(s,op);if(s!=='open')assert.equal(next,null);if(next!==null)walk(next,depth-1);}}
 walk('open',4); assert.equal(n,3);
});

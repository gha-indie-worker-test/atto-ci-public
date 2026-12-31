import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {encode_actor_id, decode_actor_id, actor_id_hash, actor_ref_token, parse_actor_ref_token} from '../reference/persistence-sidecar/identity.mjs';
const prefix='4f41494401000874656e616e742d610008636f6d6d65726365000d73686f7070696e675f63617274';
const id=key=>({tenant:'tenant-a',namespace:'commerce',actor_type:'shopping_cart',key});
const rows=[
 ['existing',{kind:'string',value:'customer-42'},'01000b637573746f6d65722d3432','b2dbb6759eda51e096106dd0a0c9b87b29ba03d9df9008650152674bdd5f3498'],
 ['string42',{kind:'string',value:'42'},'0100023432','1a4e6991224f7939e602c91c0113550acedf6bb441a1209171cf3a7343da458e'],
 ['u64',{kind:'u64',value:42n},'03000000000000002a','3588df01b187f32728f05d87036dc448ff243fd17b5c9594637c67e25fd5c964'],
 ['i64',{kind:'i64',value:42n},'04000000000000002a','5db6a92294e8f188daaae2f0b055b893036d70071bdc6ffdb15fcde8e55bfbe5'],
 ['u64max',{kind:'u64',value:18446744073709551615n},'03ffffffffffffffff','ebb534b26c900b0bddb9f4df0b25588c91eb622eeb0159ec44818a9bf03e6699'],
 ['i64min',{kind:'i64',value:-9223372036854775808n},'048000000000000000','d1183e38e75d7e80bc9bc06f5f4eda88cfafbcdec52ff6da2838557428da6ef2'],
 ['uuid',{kind:'uuid',value:'018f1234-5678-7abc-8def-0123456789ab'},'02018f123456787abc8def0123456789ab','ea414da43c09a49b26b08175733defaed92f14260d5f8c01bdf231a63716b890'],
 ['compound',{kind:'compound',items:[{kind:'string',value:'é'},{kind:'u64',value:42n},{kind:'i64',value:-1n}]},'0503010002c3a903000000000000002a04ffffffffffffffff','5c74527f74cd1c57bab1edffb2f93657f65592f313a44fda02ccf96fe275e927'],
 ['leading BOM',{kind:'string',value:'\ufeffx'},'010004efbbbf78','fb9960999dcf996d1bba02d7a397f2daf5c27ec7e40a6fcda2c41ffe4124b8b2'],
 ['astral',{kind:'string',value:'😀'},'010004f09f9880','a21ee2e9d7b9b1326c344ced8c71f16f88adacd8aefcefdc4b2a97b27ff409b4']
];
for(const [name,key,suffix,hash] of rows)test('OAID golden '+name,()=>{
 const value=id(key),bytes=encode_actor_id(value);
 assert.equal(bytes.toString('hex'),prefix+suffix);
 assert.equal(actor_id_hash(value),hash);
 assert.deepEqual(decode_actor_id(bytes),value);
 assert.deepEqual(parse_actor_ref_token(actor_ref_token(value)),value);
});
for(const field of ['tenant','namespace','actor_type'])test('leading U+FEFF in '+field,()=>{
 const value={...id(rows[0][1]),[field]:'\ufeffx'};
 assert.deepEqual(decode_actor_id(encode_actor_id(value)),value);
});
for(const [name,key] of [
 ['decomposed NFC',{kind:'string',value:'e\u0301'}],
 ['unpaired surrogate',{kind:'string',value:'\ud800'}],
 ['control',{kind:'string',value:'x\u0000'}],
 ['empty',{kind:'string',value:''}],
 ['oversize',{kind:'string',value:'é'.repeat(129)}],
 ['u64 overflow',{kind:'u64',value:1n<<64n}],
 ['i64 underflow',{kind:'i64',value:-(1n<<63n)-1n}],
 ['nested compound',{kind:'compound',items:[{kind:'compound',items:[rows[0][1],rows[1][1]]},rows[1][1]]}]
])test('reject '+name,()=>assert.throws(()=>encode_actor_id(id(key))));
const good=Buffer.from(prefix+rows[0][2],'hex');
for(const [name,bytes] of [
 ['trailing',Buffer.concat([good,Buffer.from([0])])],
 ['truncated',good.subarray(0,-1)],
 ['unknown version',Buffer.concat([good.subarray(0,4),Buffer.from([2]),good.subarray(5)])],
 ['invalid UTF8',Buffer.from(prefix+'010001ff','hex')],
 ['noncanonical NFC wire',Buffer.from(prefix+'01000365cc81','hex')]
])test('reject '+name,()=>assert.throws(()=>decode_actor_id(bytes)));

// Keep the original independent fixed goldens as a drift guard for the shared corpus.
test('machine-readable OAID corpus matches independent goldens',()=>{
 const m=JSON.parse(readFileSync(new URL('../contracts/atto-theatre-oaid-v1-goldens.json',import.meta.url),'utf8'));
 assert.equal(m.schema,'atto.oaid-golden-vectors/1');
 assert.equal(m.hash_domain,'ORESLANG_ACTOR_ID_V1\0');
 assert.deepEqual(m.identity,{tenant:'tenant-a',namespace:'commerce',actor_type:'shopping_cart'});
 assert.equal(m.vectors.length,rows.length);
 function restore(k){
  if(k.kind==='i64'||k.kind==='u64'){
   assert.match(k.decimal,/^(0|-?[1-9][0-9]*)$/);
   return {kind:k.kind,value:BigInt(k.decimal)};
  }
  if(k.kind==='compound')return {kind:k.kind,items:k.items.map(restore)};
  return k;
 }
 for(let i=0;i<rows.length;i++){
  const [name,key,suffix,hash]=rows[i], v=m.vectors[i];
  assert.equal(v.id,name);
  assert.deepEqual(restore(v.key),key);
  assert.equal(v.canonical_hex,prefix+suffix);
  assert.equal(v.sha256,hash);
  assert.equal(encode_actor_id({...m.identity,key:restore(v.key)}).toString('hex'),v.canonical_hex);
  assert.equal(actor_id_hash({...m.identity,key:restore(v.key)}),v.sha256);
 }
});

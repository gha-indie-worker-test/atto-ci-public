// Synchronous trusted-host transport adapter, not an HTTP/TLS server.
// The caller supplies a bounded byte transport and independently trusted policy.
import {createHash,createPublicKey,randomBytes,sign,verify} from 'node:crypto';
import {genesis,link} from './journal-chain.mjs';
const fail=c=>{throw Error(c)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const id=s=>typeof s==='string'&&s.length>0&&s===s.normalize('NFC')&&Buffer.byteLength(s)<=128&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s);
const scopeOk=s=>Array.isArray(s)&&s.length===3&&s.every(id);
const wire=x=>Buffer.from(JSON.stringify(x),'utf8');
const same=(a,b)=>a.version===b.version&&a.head===b.head;
const proof=p=>{if(!p||!uint(p.version)||!hex(p.head))fail('INVALID_PROOF');return [p.version,p.head]};
const unproof=p=>{if(!Array.isArray(p)||p.length!==2)fail('INVALID_PROOF');const x={version:p[0],head:p[1]};proof(x);return x};
const maxWire=24*1024*1024;
function parse(b){if(!Buffer.isBuffer(b)||b.length>maxWire)fail('RPC_WIRE_LIMIT');let v;try{v=JSON.parse(b.toString('utf8'))}catch{fail('RPC_INVALID_JSON')}if(!wire(v).equals(b))fail('RPC_NONCANONICAL');return v}
export function keyId(k){if(!k||!['public','private'].includes(k.type)||k.asymmetricKeyType!=='ed25519')fail('INVALID_KEY');return sha((k.type==='private'?createPublicKey(k):k).export({type:'spki',format:'der'}))}
function signed(key,body){if(key?.type!=='private')fail('INVALID_PRIVATE_KEY');keyId(key);return wire([body,sign(null,wire(body),key).toString('base64')]);}
function verifySigned(key,body,sig){if(key?.type!=='public'||typeof sig!=='string'||sig.length!==88)fail('RPC_SIGNATURE');const bytes=Buffer.from(sig,'base64');if(bytes.length!==64||bytes.toString('base64')!==sig||!verify(null,wire(body),key,bytes))fail('RPC_SIGNATURE')}
function split(b){const a=parse(b);if(!Array.isArray(a)||a.length!==2||!Array.isArray(a[0]))fail('RPC_INVALID_ENVELOPE');return a}
function encodeEvents(events){if(!Array.isArray(events)||events.length<1||events.length>256)fail('RPC_BATCH_LIMIT');let total=0;return events.map(e=>{if(!e||!id(e.opId)||!uint(e.version)||e.version<1||!uint(e.schemaVersion)||e.schemaVersion<1||!Buffer.isBuffer(e.payload)||e.payload.length>1048576||e.payload.length>16777216-total)fail('RPC_EVENT_LIMIT');total+=e.payload.length;return [e.version,e.schemaVersion,e.opId,e.payload.toString('base64')]})}
function decodeEvents(rows){if(!Array.isArray(rows)||rows.length<1||rows.length>256)fail('RPC_BATCH_LIMIT');let total=0;return rows.map(r=>{if(!Array.isArray(r)||r.length!==4||typeof r[3]!=='string'||r[3].length>1398104)fail('RPC_EVENT_LIMIT');const payload=Buffer.from(r[3],'base64');if(payload.toString('base64')!==r[3]||payload.length>1048576||payload.length>16777216-total||!uint(r[0])||r[0]<1||!uint(r[1])||r[1]<1||!id(r[2]))fail('RPC_EVENT_LIMIT');total+=payload.length;return {version:r[0],schemaVersion:r[1],opId:r[2],payload}})}
function now(clock){const n=clock();if(!uint(n))fail('RPC_CLOCK');return n}
// Immutable allowlist. Deployment must independently retain the minimum
// permitted policy generation; this class cannot prevent rollback of that authority.
export class AnchorPolicy {
  #keys=new Map();#generation;
  constructor({generation,minimumGeneration,clients}){
    if(!uint(generation)||generation<1||!uint(minimumGeneration)||minimumGeneration<1||generation<minimumGeneration||!Array.isArray(clients)||clients.length>256)fail('RPC_POLICY_ROLLBACK');
    this.#generation=generation;
    for(const c of clients){if(c.publicKey?.type!=='public'||!Array.isArray(c.scopes)||c.scopes.length>256||!c.scopes.every(scopeOk))fail('RPC_POLICY');const kid=keyId(c.publicKey);if(this.#keys.has(kid))fail('RPC_DUPLICATE_KEY');this.#keys.set(kid,{key:c.publicKey,scopes:new Set(c.scopes.map(s=>JSON.stringify(s)))})}
    Object.freeze(this);
  }
  get generation(){return this.#generation}
  authorize(kid,scope,generation){if(generation!==this.#generation)fail('RPC_POLICY_GENERATION');const c=this.#keys.get(kid);if(!c||!c.scopes.has(JSON.stringify(scope)))fail('RPC_DENIED');return c.key}
}
export class AnchorAuthority {
  #store;#policy;#key;#clock;#last=0;
  constructor({store,policy,privateKey,clock=Date.now}){if(!store||!(policy instanceof AnchorPolicy)||privateKey?.type!=='private'||typeof clock!=='function')fail('RPC_CONFIG');keyId(privateKey);this.#store=store;this.#policy=policy;this.#key=privateKey;this.#clock=clock;Object.freeze(this)}
  handle(packet){const [body,sig]=split(packet);if(body.length!==10)fail('RPC_INVALID_REQUEST');const [domain,generation,kid,authority,nonce,issued,expires,op,scope,args]=body;
    if(domain!=='atto.anchor.rpc.request.v1'||!hex(kid)||authority!==keyId(this.#key)||!hex(nonce)||!uint(issued)||!uint(expires)||expires<issued||expires-issued>30000||!scopeOk(scope)||!Array.isArray(args))fail('RPC_INVALID_REQUEST');
    const key=this.#policy.authorize(kid,scope,generation);verifySigned(key,body,sig);
    const t=now(this.#clock);if(t<this.#last)fail('RPC_CLOCK_REGRESSION');this.#last=t;if(t<issued||t>expires)fail('RPC_EXPIRED');
    let result;
    if(op==='read'&&args.length===0)result=this.#store.read(scope);
    else if(op==='advance'&&args.length===3)result=this.#store.advance(scope,unproof(args[0]),decodeEvents(args[1]),unproof(args[2]));
    else fail('RPC_INVALID_OPERATION');
    return signed(this.#key,['atto.anchor.rpc.response.v1',generation,authority,nonce,sha(wire(body)),proof(result)]);
  }
}
export class AuthenticatedAnchorClient {
  #transport;#key;#authority;#generation;#clock;#observed=new Map();
  constructor({transport,privateKey,authorityPublicKey,generation,clock=Date.now}){if(typeof transport!=='function'||privateKey?.type!=='private'||authorityPublicKey?.type!=='public'||!uint(generation)||generation<1||typeof clock!=='function')fail('RPC_CONFIG');keyId(privateKey);keyId(authorityPublicKey);this.#transport=transport;this.#key=privateKey;this.#authority=authorityPublicKey;this.#generation=generation;this.#clock=clock;Object.freeze(this)}
  #call(op,scope,args){if(!scopeOk(scope))fail('RPC_INVALID_SCOPE');const t=now(this.#clock);if(t>Number.MAX_SAFE_INTEGER-30000)fail('RPC_CLOCK');const nonce=randomBytes(32).toString('hex'),authority=keyId(this.#authority);
    const body=['atto.anchor.rpc.request.v1',this.#generation,keyId(this.#key),authority,nonce,t,t+30000,op,[...scope],args];const packet=signed(this.#key,body);if(packet.length>maxWire)fail('RPC_WIRE_LIMIT');
    const [r,sig]=split(this.#transport(packet));if(r.length!==6||r[0]!=='atto.anchor.rpc.response.v1'||r[1]!==this.#generation||r[2]!==authority||r[3]!==nonce||r[4]!==sha(wire(body)))fail('RPC_RESPONSE_BINDING');verifySigned(this.#authority,r,sig);
    const received=now(this.#clock);if(received<t||received>t+30000)fail('RPC_EXPIRED');const value=unproof(r[5]);if(op==='advance'&&!same(value,unproof(args[2])))fail('RPC_COMMIT_MISMATCH');
    const sk=JSON.stringify(scope),old=this.#observed.get(sk);if(old&&(value.version<old.version||(value.version===old.version&&!same(old,value))))fail('RPC_ANCHOR_REGRESSION');if(!old&&this.#observed.size>=4096)fail('RPC_SCOPE_LIMIT');this.#observed.set(sk,value);return {...value};
  }
  read(scope){return this.#call('read',scope,[])}
  advance(scope,expected,events,committed){return this.#call('advance',scope,[proof(expected),encodeEvents(events),proof(committed)])}
  verifyHistory(scope,events,committed){proof(committed);const anchor=this.read(scope);if(committed.version<anchor.version)fail('ANCHOR_ROLLBACK');let version=0,head=genesis(scope),total=0,reached=anchor.version===0;if(reached&&head!==anchor.head)fail('ANCHOR_PREFIX_MISMATCH');
    for(const e of events){if(++version>262144||!e||e.version!==version||!id(e.opId)||!Buffer.isBuffer(e.payload)||e.payload.length>16777216-total)fail('ANCHOR_PROOF_LIMIT');total+=e.payload.length;head=link(head,e);if(version===anchor.version){if(head!==anchor.head)fail('ANCHOR_PREFIX_MISMATCH');reached=true}}
    const actual={version,head};if(!reached||!same(actual,committed))fail('ANCHOR_COMMIT_PROOF_MISMATCH');if(!same(this.read(scope),anchor))fail('ANCHOR_CAS_CONFLICT');return {anchor,committed:actual,unanchoredEvents:version-anchor.version};
  }
}

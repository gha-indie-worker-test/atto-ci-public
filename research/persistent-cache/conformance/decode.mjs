// Proposed canonical metadata decoder; not a cache authorization mechanism.
const DOMAIN=Buffer.from('atto.incremental.decl-id.v1\0','ascii');
const KINDS=new Set(['function','method','constructor','type','field','actor','constant']);
// Do not discard a leading BOM: U+FEFF is a valid identity character.
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
function need(ok){if(!ok)throw new TypeError('invalid canonical declaration identity');}
export function decodeIdentity(input){
 need(input instanceof Uint8Array && input.byteLength<=65536);
 const b=Buffer.from(input.buffer,input.byteOffset,input.byteLength);
 let p=0;
 function take(n){need(Number.isSafeInteger(n)&&n>=0&&n<=b.length-p);const v=b.subarray(p,p+n);p+=n;return v;}
 function count(){return take(4).readUInt32BE();}
 function field(max=4096){const n=count();need(n>0&&n<=max);const value=take(n);for(const c of value)need(c>=32&&c!==127);return utf8.decode(value);}
 function list(){const n=count();need(n<=128);return Array.from({length:n},()=>field());}
 need(take(DOMAIN.length).equals(DOMAIN));
 const packageInstance=field(512),tag=take(1)[0],scope=field();
 let scopeKind;
 if(tag===78){scopeKind='namespace';need(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(scope));}
 else if(tag===70){scopeKind='file';need(scope.endsWith('.atto')&&!scope.includes('\\')&&!scope.includes(':')&&scope.split('/').every(s=>s&&s!=='.'&&s!=='..'));}
 else need(false);
 const enclosing=list(),kind=field(),name=field(512),overload=list();
 need(KINDS.has(kind)&&p===b.length);
 return {packageInstance,scopeKind,scope,enclosing,kind,name,overload};
}

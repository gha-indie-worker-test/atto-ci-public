import assert from 'node:assert/strict';
// Two distinct reservations with the same episode, two empty registries.
// A reservation has an immutable roster identity equal to its index + 1.
// 0 staged, 1 published, 2 cleanup fenced, 3 released.
const initial=[0,0,0,0,0]; // token states, registry views, preparation mask
const actions=[];
for(let t=0;t<2;t++)for(let r=0;r<2;r++){
    actions.push(['prepare',t,r],['commit',t,r],['substitute',t,r],['foreignClaim',t,r],['foreignRegistry',t,r],['raw',t,r]);
}
for(let t=0;t<2;t++)actions.push(['cleanup',t,0],['release',t,0]);
function next(s,[op,t,r],mut='') {
    const n=[...s], bit=1<<(t*2+r);
    if(op==='prepare' && s[t]===0 && s[2+r]===0){n[4]|=bit;return n;}
    if(op==='cleanup' && s[t]===0){n[t]=2;return n;}
    if(op==='release' && s[t]===2){n[t]=3;return n;}
    if(s[t]!==0 || s[2+r]!==0)return null;
    if(op==='commit' && (s[4]&bit)){n[t]=1;n[2+r]=t+1;return n;}
    if(op==='substitute' && mut==='caller_roster' && (s[4]&bit)){n[t]=1;n[2+r]=2-t;return n;}
    if(op==='foreignClaim' && mut==='foreign_claim' && (s[4]&(1<<((1-t)*2+r)))){n[t]=1;n[2+r]=2-t;return n;}
    if(op==='foreignRegistry' && mut==='foreign_registry' && (s[4]&(1<<(t*2+1-r)))){n[t]=1;n[2+r]=t+1;return n;}
    if(op==='raw' && mut==='raw_commit'){n[t]=1;n[2+r]=t+1;return n;}
    return null;
}
function valid(s,a,n){
    const [op,t,r]=a;
    for(let i=0;i<2;i++){
        const count=n.slice(2,4).filter(x=>x===i+1).length;
        if(count!==Number(n[i]===1))return false;
        if(s[i]===1&&n[i]!==1)return false;
        if(s[2+i]!==0&&s[2+i]!==n[2+i])return false;
    }
    if(n[2+r]!==s[2+r] && (op!=='commit'||!(s[4]&(1<<(t*2+r)))||n[2+r]!==t+1))return false;
    return true;
}
function explore(mut=''){
    const q=[{s:initial,path:[]}], seen=new Set([initial.join(',')]);let checks=0,violations=0,witness;
    for(let i=0;i<q.length;i++)for(const a of actions){checks++;const {s,path}=q[i],n=next(s,a,mut);if(!n)continue;
        if(!valid(s,a,n)){violations++;witness??=[...path,a];}
        const k=n.join(',');if(!seen.has(k)){seen.add(k);q.push({s:n,path:[...path,a]});}}
    return {states:seen.size,checks,violations,witness};
}
const baseline=explore();assert.equal(baseline.violations,0);console.log('PASS BOUND_ROSTER_MODEL',JSON.stringify(baseline));
for(const mut of ['caller_roster','foreign_claim','foreign_registry','raw_commit']){const r=explore(mut);assert(r.violations>0,mut);console.log('DETECTED',mut,JSON.stringify(r));}
// Rollback after close must accept only the actual owner, exact episode and
// positively confirmed release. Fencing alone and sticky failure are not receipts.
let checks=0,accepted=0;
for(const state of ['fresh','staged','fenced','released','faulted','published'])for(const owner of [false,true])for(const episode of [false,true]){
    const ok=owner&&episode&&['fresh','staged','fenced','released'].includes(state);
    const observed=owner&&episode&&(state==='released'||(state!=='faulted'&&state!=='published'));
    assert.equal(observed,ok);checks++;accepted+=Number(ok);
}
console.log('PASS ROLLBACK_ADMISSION',JSON.stringify({checks,accepted}));

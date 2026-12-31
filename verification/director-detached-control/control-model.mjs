import assert from 'node:assert/strict';
// Two independent, same-episode reservations, one CONTROL allocator, and
// ordinary live attachments. IDs 2..5, sentinel 6. Each reservation represents
// one selected guardian root; the Java integration separately covers 2/3 roots.
// State: next, issued bitset, live bitset, [phase,id,charge] for each reservation.
const initial = [2,0,0,0,0,0,0,0,0];
const actions = ['stage','bad_parent','bad_generation','foreign_owner','duplicate_old',
    'rollback','dispose','fault','repeat','attach'];
const offsets = [3,6];
const bit = id => 1 << (id - 2);
function step(s, action, slot, mutant='') {
    const n = [...s], p=offsets[slot], phase=s[p];
    const allocate = () => {
        if (n[0] === 6) return 0;
        const id=n[0]++; n[1] |= bit(id); return id;
    };
    if (action === 'attach') {
        const id=allocate(); if (!id) return null; n[2] |= bit(id); return n;
    }
    if (['bad_parent','bad_generation','foreign_owner','duplicate_old'].includes(action)) {
        if (mutant!==action) return null;
        action='stage';
    }
    if (action === 'stage' || action === 'rollback') {
        if (phase!==0) return null;
        const id=allocate(); if (!id) return null;
        n[p]=action==='rollback'?2:1; n[p+1]=id; n[p+2]=action==='rollback'?0:1;
        if (mutant==='visible_dormant') n[2] |= bit(id);
        return n;
    }
    if (action==='dispose' && phase===1) {
        n[p]=2;n[p+2]=0;
        if(mutant==='recycle') {n[0]=s[p+1];n[1]&=~bit(s[p+1]);}
        return n;
    }
    if (action==='fault' && phase===1) {
        n[p]=3; if(mutant==='refund_fault')n[p+2]=0;return n;
    }
    if (action==='repeat' && phase!==0 && mutant==='reissue') {
        const id=allocate(); if(!id)return null;n[p]=1;n[p+1]=id;n[p+2]=1;return n;
    }
    return null;
}
function valid(s,n,action,slot) {
    if (n[0]<s[0] || n[0]>6 || (n[1]&s[1])!==s[1]) return false;
    if (n[1]!==((1<<(n[0]-2))-1) || (n[2]&~n[1]))return false;
    if (['bad_parent','bad_generation','foreign_owner','duplicate_old','repeat'].includes(action)) return false;
    const ids=[];
    for(const p of offsets) {
        const [phase,id,charge]=n.slice(p,p+3);
        if (charge!==Number(phase===1||phase===3))return false;
        if (phase!==0){if(id<2||id>=n[0]||!(n[1]&bit(id))||(n[2]&bit(id)))return false;ids.push(id);}
        if(s[p]!==0 && s[p+1]!==id)return false;
        if(s[p]===3 && phase!==3)return false;
    }
    return new Set(ids).size===ids.length;
}
function explore(mutant='') {
    const queue=[{s:initial,path:[]}],seen=new Set([initial.join(',')]);
    let attempts=0,accepted=0,violations=0,witness;
    for(let i=0;i<queue.length;i++){
        const {s,path}=queue[i];
        for(let slot=0;slot<2;slot++)for(const action of actions){
            ++attempts;const n=step(s,action,slot,mutant);if(!n)continue;
            ++accepted;
            if(!valid(s,n,action,slot)){++violations;witness??=[...path,[action,slot]];}
            // Do not explore beyond a detected invariant violation: it is already a witness.
            else if(!seen.has(n.join(','))){seen.add(n.join(','));queue.push({s:n,path:[...path,[action,slot]]});}
        }
    }
    return {states:seen.size,attempts,accepted,denied:attempts-accepted,violations,witness};
}
const base=explore();assert.equal(base.violations,0);console.log('PASS DETACHED_CONTROL_MODEL',JSON.stringify(base));
for(const m of ['bad_parent','bad_generation','foreign_owner','duplicate_old','visible_dormant','recycle','refund_fault','reissue']){
    const r=explore(m);assert(r.violations>0,m);console.log('DETECTED',m,JSON.stringify(r));
}

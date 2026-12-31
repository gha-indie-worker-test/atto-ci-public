// Backend-neutral reference checker for a finite reverse-dependency certificate.
// Exact graph and seed extraction are external obligations. Edges are dependency -> dependent.
// Numeric node identities are scoped to the supplied snapshot; no compiler or cache authority.
const MAX_NODES=4096;
const MAX_EDGES=65536;
const index=(i,n)=>Number.isSafeInteger(i)&&i>=0&&i<n;
function exactArray(a,n){
    if(!Array.isArray(a)||a.length!==n)return false;
    for(let i=0;i<n;i++)if(!Object.hasOwn(a,i))return false;
    return true;
}
export function verifyInvalidationCertificate(n,oldEdges,newEdges,seeds,certificate){
    if(!Number.isSafeInteger(n)||n<0||n>MAX_NODES||
       !Array.isArray(oldEdges)||!Array.isArray(newEdges)||
       oldEdges.length+newEdges.length>MAX_EDGES||
       !Array.isArray(seeds)||seeds.length>n||!exactArray(certificate,n))return false;
    const roots=new Set();
    for(const s of seeds){if(!index(s,n)||roots.has(s))return false;roots.add(s);}
    const incoming=Array.from({length:n},()=>new Set());
    for(const edges of [oldEdges,newEdges]){
        for(const e of edges){
            if(!exactArray(e,2)||!index(e[0],n)||!index(e[1],n))return false;
            const [u,v]=e;
            incoming[v].add(u);
            if(certificate[u]!==null&&certificate[v]===null)return false;
        }
    }
    for(let v=0;v<n;v++){
        const row=certificate[v];
        if(row===null){if(roots.has(v))return false;continue;}
        if(typeof row!=='object'||!exactArray(row,2))return false;
        const [rank,parent]=row;
        if(!index(rank,n))return false;
        if(roots.has(v)){
            if(rank!==0||parent!==null)return false;
        }else{
            if(rank===0||!index(parent,n)||!incoming[v].has(parent))return false;
            const p=certificate[parent];
            if(!exactArray(p,2)||!index(p[0],n)||p[0]>=rank)return false;
        }
    }
    return true;
}

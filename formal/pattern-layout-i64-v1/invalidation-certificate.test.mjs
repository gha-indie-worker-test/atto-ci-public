import {verifyInvalidationCertificate as verify} from './invalidation-certificate.mjs';
const check=(b,m)=>{if(!b)throw Error(m);};
const edges=(n,mask)=>Array.from({length:n*n},(_,i)=>i).filter(i=>mask&(1<<i)).map(i=>[Math.floor(i/n),i%n]);
const nodes=(n,mask)=>Array.from({length:n},(_,i)=>i).filter(i=>mask&(1<<i));
function oracle(n,oldEdges,newEdges,seeds){
    const reach=Array.from({length:n},(_,u)=>Array.from({length:n},(_,v)=>u===v));
    for(const [u,v] of [...oldEdges,...newEdges])reach[u][v]=true;
    for(let k=0;k<n;k++)for(let u=0;u<n;u++)for(let v=0;v<n;v++)
        reach[u][v] ||= reach[u][k]&&reach[k][v];
    return Array.from({length:n},(_,v)=>seeds.some(u=>reach[u][v]));
}
const matches=(cert,want)=>cert.every((row,v)=>(row!==null)===want[v]);
function witness(n,es,seeds,selected){
    const c=Array(n).fill(null);
    for(const v of seeds)if(selected.includes(v))c[v]=[0,null];
    for(let rank=1;rank<n;rank++){
        for(const [u,v] of es)if(selected.includes(v)&&c[v]===null&&c[u]!==null&&c[u][0]===rank-1)c[v]=[rank,u];
    }
    for(const v of selected)if(c[v]===null)c[v]=[0,null];
    return c;
}
let exhaustive=0,accepted=0,rejected=0;
const options=[null,[0,null],[1,0],[1,1]];
for(let a=0;a<16;a++)for(let b=0;b<16;b++)for(let s=0;s<4;s++){
    const old=edges(2,a),fresh=edges(2,b),seeds=nodes(2,s),want=oracle(2,old,fresh,seeds);
    let witnessed=false;
    for(const x of options)for(const y of options){
        const cert=[x,y],ok=verify(2,old,fresh,seeds,cert);exhaustive++;
        if(ok){check(matches(cert,want),'unsound two-node certificate');accepted++;witnessed=true;}
        else rejected++;
    }
    check(witnessed,'missing two-node closure witness');
}
let subsetCases=0;
for(let mask=0;mask<512;mask++)for(let s=0;s<8;s++){
    const es=edges(3,mask),old=es.filter((_,i)=>i%2===0),fresh=es.filter((_,i)=>i%2===1),seeds=nodes(3,s);
    const want=oracle(3,old,fresh,seeds);
    for(let subset=0;subset<8;subset++){
        const c=witness(3,es,seeds,nodes(3,subset));
        check(verify(3,old,fresh,seeds,c)===matches(c,want),'three-node closure mismatch');
        subsetCases++;
    }
}
const negative=[
    [-1,[],[],[],[]],[4097,[],[],[],[]],[1.5,[],[],[],[]],
    [1,[[0,1]],[],[],[null]],[1,[[0]],[],[],[null]],
    [1,[],[],[0,0],[[0,null]]],[1,[],[],[1],[null]],
    [1,[],[],[0],[null]],[1,[],[],[],[[0,null]]],
    [2,[],[],[0],[[0,null],[1,0]]],
    [2,[[0,1]],[],[0],[[0,null],null]],
    [2,[],[[0,1]],[0],[[0,null],null]],
    [2,[[0,1],[1,0]],[],[],[[1,1],[1,0]]],
    [2,[[0,1]],[],[0],[[0,null],[2,0]]],
    [1,[],[],[0],[[0,0]]],[1,[],[],[0],[[0,null,0]]],
    [1,[],[],[],Array(1)],[1,Array(1),[],[],[null]],
    [1,[],[],[],[undefined]],[1,[],[],[],[{}]],
    [1,Array.from({length:65537},()=>[0,0]),[],[],[null]]
];
for(const args of negative)check(!verify(...args),'malformed certificate accepted');
check(verify(0,[],[],[],[]),'empty graph');
const n=4096,chain=Array.from({length:n-1},(_,i)=>[i,i+1]),cert=Array.from({length:n},(_,i)=>[i,i?i-1:null]);
check(verify(n,chain,[],[0],cert),'maximum chain');
const broken=cert.slice();broken[n-1]=null;
check(!verify(n,chain,[],[0],broken),'maximum chain missing terminal');
console.log(JSON.stringify({schema:'atto.invalidation.reference-check.v1',exhaustive,accepted,rejected,subsetCases,negative:negative.length+1,maxNodes:n,scope:'finite reference certificate checker; not compiler graph extraction'}));

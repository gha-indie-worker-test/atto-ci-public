import {canonicalContext,verifyBoundInvalidation as verify} from './bound-invalidation.mjs';
const check=(b,m)=>{if(!b)throw Error(m);};
const clone=x=>JSON.parse(JSON.stringify(x));
const context={schema:'atto.invalidation.context.v1',producer:'atto-source.cranelift',profile:'scalar-v1',
    oldSource:'a'.repeat(64),newSource:'b'.repeat(64),compiler:'c'.repeat(64),config:'d'.repeat(64),
    nodes:['a','b','c','d'],oldEdges:[[0,1],[1,2]],newEdges:[[0,1],[1,3]],seeds:[0]};
const receipt={context:clone(context),certificate:[[0,null],[1,0],[2,1],[2,1]]};
check(verify(context,receipt),'valid receipt');
check(verify(context,{...receipt,context:Object.fromEntries(Object.entries(context).reverse())}),'object field order');
let identityNegatives=0;
for(const [key,value] of [
    ['producer','atto-source.js'],['profile','scalar-v2'],['oldSource','e'.repeat(64)],['newSource','e'.repeat(64)],
    ['compiler','e'.repeat(64)],['config','e'.repeat(64)],['nodes',['a','b','c','e']],
    ['oldEdges',[[0,1],[1,3]]],['newEdges',[[0,1],[1,2]]],['seeds',[1]]
]){
    const r=clone(receipt);r.context[key]=value;
    check(canonicalContext(r.context)!==null,'mutation must remain canonical '+key);
    check(!verify(context,r),'stale context accepted '+key);identityNegatives++;
}
let shapeNegatives=0;
const mutations=[
    c=>{delete c.compiler;},c=>{c.extra=true;},c=>{c.schema='other';},
    c=>{c.oldSource='a'.repeat(64)+'\n';},c=>{c.compiler='A'.repeat(64);},
    c=>{c.producer+='\n';},c=>{c.profile='';},c=>{c.nodes[0]='a\n';},
    c=>{c.nodes=['b','a','c','d'];},c=>{c.nodes=['a','a','c','d'];},
    c=>{c.nodes[0]='x'.repeat(257);},c=>{c.oldEdges.reverse();},
    c=>{c.oldEdges=[[0,1],[0,1]];},c=>{c.oldEdges=[[0,4]];},
    c=>{c.oldEdges=[[0,1,2]];},c=>{c.newEdges=[[1,-0]];},
    c=>{c.seeds=[0,0];},c=>{c.seeds=[1,0];},c=>{c.nodes=Array(4097).fill('a');},
    c=>{c.newEdges=Array(65537).fill([0,1]);},c=>{delete c.nodes[2];}
];
for(const mutate of mutations){
    const r=clone(receipt);mutate(r.context);
    check(canonicalContext(r.context)===null,'malformed context admitted');
    check(!verify(context,r)&&!verify(r.context,r),'malformed context accepted');
    shapeNegatives++;
}
let certificateNegatives=0;
for(const certificate of [
    [null,[1,0],[2,1],[2,1]],[[0,null],[1,0],null,[2,1]],
    [[0,null],[1,0],[2,3],[2,1]],[[0,null],[1,0],[2,1],[2,2]],
    [[0,null],[1,0],[2,1],[1,1]],[[0,null],[1,0],[2,1]]
]){
    check(!verify(context,{context:clone(context),certificate}),'invalid closure accepted');
    certificateNegatives++;
}
check(!verify(context,{...receipt,extra:true}),'extra receipt field');
check(!verify(null,receipt),'no independent context');
console.log(JSON.stringify({schema:'atto.invalidation.bound-reference.v1',identityNegatives,shapeNegatives,certificateNegatives,otherNegatives:2,positive:2,scope:'exact independently supplied context equality; not extraction or authenticity'}));

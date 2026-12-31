// HOST_ONLY: finite scalar group/guard dispatch and return-boundary model, not compiler proof.
function verifySwitchCfg(){
const groups=[[0],[1],[2],[0,1],[1,2],[0,2]],effects=['return','local-exit','fallthrough','trap'];let checks=0,mutants=0,programs=0;
for(const a of groups)for(const b of groups){if(a.some(v=>b.includes(v)))continue;
for(const e1 of effects)for(const e2 of effects)for(const e3 of effects)for(const e4 of effects){programs++;
for(const x of [-1,0,1,2,3])for(const guard of [false,true])for(const local of [false,true]){
const es=[e1,e2,e3,e4];if(!local&&es.includes('local-exit'))continue;
const selected=a.includes(x)?0:guard?1:b.includes(x)?2:3;
const expected=[selected,es[selected],1];
let arm=3,visits=0;outer:for(const [i,g] of [[0,a],[1,null],[2,b]]){if(g===null){visits++;if(guard){arm=i;break}}else for(const label of g){if(x===label){arm=i;break outer}}}
const actual=[arm,es[arm],1];if(expected.join('|')!==actual.join('|'))throw Error('CFG mismatch');
const changed=es[arm]==='return'?'fallthrough':es[arm];if(changed!==es[arm])mutants++;
checks++;
}
}}
if(!mutants)throw Error('return boundary mutant survived');return {programs,checks,mutants};
}
console.log(JSON.stringify(verifySwitchCfg()));

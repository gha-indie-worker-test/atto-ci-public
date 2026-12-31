// Bounded hierarchical DATA credit and pre-reserved CONTROL model.
// Three DATA slots, two domains, two generations, one supervisor notice per
// domain lifetime. All transitions are serialized; settle presupposes actual
// quiescence. CONTROL state is a separately reserved trusted lane, not guest
// admission, and delivery requires a scheduled deliver event. No fairness,
// dynamic supervisor reservations, or runtime implementation proof.
function explore(mutant='') {
 const initial={slots:[null,null,null],generation:[0,0,0],closed:[false,false],control:[0,0]};
 const domain=[0,0,1],localBytes=[2,2],globalBytes=3,globalItems=2;
 const events=[];
 for(let d=0;d<2;d++)for(const k of ['close','notice','deliver'])events.push({k,d});
 for(let i=0;i<3;i++){for(let w=0;w<=3;w++)events.push({k:'admit',i,w,d:domain[i]});for(let g=1;g<=2;g++)for(const k of ['cancel','complete','settle'])events.push({k,i,g,d:domain[i]});}
 const key=s=>JSON.stringify(s),clone=s=>JSON.parse(key(s));
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 function tally(s,d=-1,liveOnly=false){let n=0,b=0;for(let i=0;i<3;i++){const x=s.slots[i];if(x&&(d===-1||domain[i]===d)&&(!liveOnly||!x.terminal)){n++;b+=x.w;}}return [n,b];}
 function admitted(s,e){const [n,b]=tally(s,-1,mutant==='logical-only'),[ln,lb]=tally(s,e.d,mutant==='logical-only');return !s.closed[e.d]&&!s.slots[e.i]&&s.generation[e.i]<2&&ln<(e.d===0?2:1)&&lb+e.w<=localBytes[e.d]&&(mutant==='ignore-global'||(n<globalItems&&b+e.w<=globalBytes));}
 function step(s,e){const t=clone(s),d=e.d,i=e.i,x=t.slots[i];switch(e.k){
 case 'close':t.closed[d]=true;break;
 case 'notice':if(t.control[d]===0&&(mutant!=='control-shared'||tally(s)[0]<globalItems))t.control[d]=1;break;
 case 'deliver':if(t.control[d]===1)t.control[d]=2;break;
 case 'admit':if(admitted(s,e)){t.generation[i]++;t.slots[i]={g:t.generation[i],w:e.w,terminal:false};}break;
 case 'cancel':case 'complete':if(x&&x.g===e.g)x.terminal=true;break;
 case 'settle':if(x&&x.g===e.g&&x.terminal)t.slots[i]=null;break;
 }return t;}
 const seen=new Set(),todo=[initial];let edges=0,controlFull=0,globalDenial=0,retained=0;
 while(todo.length){const s=todo.pop(),id=key(s);if(seen.has(id))continue;seen.add(id);
 const [n,b]=tally(s);assert(n<=globalItems&&b<=globalBytes,'global capacity exceeded');for(let d=0;d<2;d++){const [ln,lb]=tally(s,d);assert(ln<=(d===0?2:1)&&lb<=localBytes[d],'local capacity exceeded');}
 for(const e of events){const t=step(s,e),d=e.d,x=s.slots[e.i];edges++;
  const [tn,tb]=tally(t);
  if((e.k==='notice'&&s.control[d]===0)||(e.k==='deliver'&&s.control[d]===1)){assert(t.control[d]===s.control[d]+1,'reserved CONTROL denied');if(n===globalItems||b===globalBytes)controlFull++;}
  if(e.k==='admit'&&!x&&!s.closed[d]&&s.generation[e.i]<2){const [ln,lb]=tally(s,d);if(ln<(d===0?2:1)&&lb+e.w<=localBytes[d]&&(n>=globalItems||b+e.w>globalBytes)){assert(key(s)===key(t),'global denial violated');globalDenial++;}}
  if((e.k==='cancel'||e.k==='complete')&&x&&x.g===e.g&&!x.terminal){assert(tn===n&&tb===b&&t.slots[e.i]?.terminal,'retained credit changed');retained++;}
  if(e.g!==undefined&&(!x||x.g!==e.g))assert(key(s)===key(t),'stale mutation');
  if(!seen.has(key(t)))todo.push(t);
 }
 }
 assert(controlFull>0&&globalDenial>0&&retained>0,'vacuous');
 return {states:seen.size,transitions:edges,controlUnderSaturation:controlFull,globalDenials:globalDenial,terminalRetentions:retained};
}
const result=explore();
const negative=[];
for(const m of ['ignore-global','logical-only','control-shared']){
 let err;try{explore(m)}catch(e){err=e.message}
 if(!err)throw Error('mutant escaped: '+m);negative.push([m,err]);
}
console.log(JSON.stringify({result,negative}));

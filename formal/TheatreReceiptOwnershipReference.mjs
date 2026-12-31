// Bounded sequential model of move-only reader handles.
console.log(JSON.stringify((function verify(){
 const init={handles:[0,0,0],issued:0,pins:0,closed:false,retired:false};
 const key=JSON.stringify;
 const actions=[["close",0,0],["retire",0,0]];
 for(let h=0;h<3;h++){actions.push(["drop",h,0]);for(let i=0;i<2;i++)actions.push(["acquire",h,i]);for(let j=0;j<3;j++)actions.push(["move",h,j]);}
 function step(s,[op,h,j],mut){
  let t={...s,handles:s.handles.slice()},ok=false;
  const drop=i=>{if(t.handles[i]){t.pins&=~(1<<(t.handles[i]-1));t.handles[i]=0;}};
  if(!s.retired){
   if(op==="close"&&!s.closed){t.closed=true;ok=true;}
   if(op==="retire"&&!s.pins&&(s.closed||s.issued===3)){t.retired=true;ok=true;}
   if(op==="acquire"&&!s.closed&&!s.handles[h]&&!(s.issued&(1<<j))){t.handles[h]=j+1;t.issued|=1<<j;t.pins|=1<<j;ok=true;}
   if(op==="drop"&&s.handles[h]){drop(h);ok=true;}
   if(op==="move"&&h!==j&&s.handles[h]){
    if(mut!=="leak-destination")drop(j);
    t.handles[j]=t.handles[h];
    if(mut!=="copy-move")t.handles[h]=0;
    if(mut==="release-source")t.pins&=~(1<<(t.handles[j]-1));
    ok=true;
   }
  }return {t,ok};
 }
 function walk(m){
  const todo=[init],seen=new Set([key(init)]);let transitions=0,moves=0,overwrites=0,retirements=0;
  for(let k=0;k<todo.length;k++){const s=todo[k];for(const a of actions){const {t,ok}=step(s,a,m);transitions++;
   let held=0;for(const h of t.handles)if(h){const b=1<<(h-1);if(held&b)throw Error("duplicate-owner");held|=b;}
   if(held!==t.pins||t.pins&~t.issued)throw Error("pin-conservation");
   if(!ok&&key(s)!==key(t))throw Error("reject-mutates");
   if(t.retired&&t.pins)throw Error("retired-live");
   if(ok&&a[0]==="move"){moves++;if(s.handles[a[2]])overwrites++;}
   if(ok&&a[0]==="retire")retirements++;
   const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
  }}return {states:seen.size,transitions,moves,overwrites,retirements};
 }
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"copy-move":"duplicate-owner","leak-destination":"pin-conservation","release-source":"pin-conservation"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+": "+got);negative[m]=got;}for(const v of Object.values(positive))if(!v)throw Error("vacuous");
 return {bounds:{handles:3,readers:2,publications:1},positive,negative,scope:"abstract sequential handle ownership, not C++ refinement"};
})(),null,2));

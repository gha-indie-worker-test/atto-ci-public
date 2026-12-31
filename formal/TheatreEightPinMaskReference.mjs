// Exhaustive abstract one-publication eight-reader mask model.
console.log(JSON.stringify((function verify(){
 const N=8,mask=(1<<N)-1;
 const pop=x=>{let n=0;for(;x;x&=x-1)n++;return n;};
 const initial={issued:0,pins:0,closed:false,retired:false};
 const key=s=>`${s.issued}/${s.pins}/${+s.closed}/${+s.retired}`;
 const actions=[["close",0],["retire",0],...Array.from({length:N},(_,i)=>[["pin",i],["release",i]]).flat()];
 function step(s,[op,i],m){let t={...s},ok=false;const b=1<<i;if(!s.retired){
 if(op==="close"&&!s.closed){t.closed=true;ok=true;}
 if(op==="pin"&&(!s.closed||m==="post-close")&&(!(s.issued&b)||m==="reissue")&&!(s.pins&b)){t.issued|=b;t.pins|=b;ok=true;}
 if(op==="release"&&(s.pins&b)){t.pins&=~b;ok=true;}
 if(op==="retire"&&(!s.pins||m==="early-retire")&&(s.closed||s.issued===mask)){t.retired=true;ok=true;}}
 return {t,ok};}
 function walk(m){
 const seen=new Set([key(initial)]),todo=[initial];let transitions=0,rejections=0,retirements=0,fullPins=0,closedLive=0;
 for(let i=0;i<todo.length;i++){const s=todo[i];if(s.pins===mask)fullPins++;if(s.closed&&s.pins)closedLive++;
 for(const a of actions){const {t,ok}=step(s,a,m);transitions++;if(!ok){rejections++;if(key(s)!==key(t))throw Error("rejection mutation");}
 if(t.pins&~t.issued||t.issued&~mask)throw Error("invalid pin mask");
 if(ok&&a[0]==="pin"&&(s.issued&(1<<a[1])))throw Error("reissue");
 if(ok&&a[0]==="pin"&&s.closed)throw Error("closed pin");
 if(ok&&a[0]==="retire"){if(s.pins)throw Error("early retirement");retirements++;}
 if(s.closed&&ok&&a[0]==="release"&&pop(t.pins)!==pop(s.pins)-1)throw Error("drain rank");
 if(s.retired&&key(s)!==key(t))throw Error("retired mutation");
 const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
 }}return {states:seen.size,transitions,rejections,retirements,fullPins,closedLive};}
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"post-close":"closed pin","reissue":"reissue","early-retire":"early retirement"})){let got="";try{walk(m);}catch(e){got=e.message;}if(got!==w)throw Error(m+": "+got);negative[m]=got;}if(!positive.fullPins||!positive.closedLive||!positive.retirements)throw Error("vacuous");return {readers:N,positive,negative,scope:"finite one-publication mask model, no C++ refinement or scheduling fairness claim"};
})(),null,2));

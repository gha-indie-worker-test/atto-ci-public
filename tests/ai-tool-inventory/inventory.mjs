let states=0, transitions=0;
function visit(cap,base,slots){
  if(slots.reduce((x,y)=>x+y,base)>cap)return;
  states++;
  const used=slots.reduce((x,y)=>x+y,base);
  for(let j=0;j<slots.length;j++)for(const reserve of [false,true])for(const effect of [false,true])for(let cost=0;cost<=8;cost++){
    const before=slots[j];
    const candidate=slots.slice();
    candidate[j]=reserve?cost:0;
    const total=candidate.reduce((x,y)=>x+y,base);
    const accept=effect&&(reserve?before===0&&cost>0&&total<=cap:before>0);
    const deltaAccept=effect&&(reserve?before===0&&cost>0&&cost<=cap-used:before>0);
    const delta=deltaAccept?(reserve?used+cost:used-before):used;
    const expected=accept?total:used;
    if(accept!==deltaAccept||expected!==delta||delta<base||delta>cap)throw Error('mismatch');
    transitions++;
  }
}
function gen(cap,base,n,slots=[]){if(n===0){visit(cap,base,slots);return;}for(let i=0;i<=cap-base-slots.reduce((x,y)=>x+y,0);i++)gen(cap,base,n-1,[...slots,i]);}
for(let n=1;n<=4;n++)for(let cap=0;cap<=8;cap++)for(let base=0;base<=cap;base++)gen(cap,base,n);
console.log(`${states} states, ${transitions} transitions`);

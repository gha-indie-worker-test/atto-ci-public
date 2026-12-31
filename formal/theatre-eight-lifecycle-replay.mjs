// Independent serial oracle: all eight reader identities, including open retirement.
const readers=Array.from({length:8},(_,i)=>i);
const prefix=['publish',...readers.map(i=>'acquire '+i),'retire',...readers.map(i=>'read '+i),...readers.map(i=>'release '+i),'retire','publish','stale 0','foreign 0','acquire 7','close','retire','rotate','read 7','release 7','retire','rotate','publish','stale 7','acquire 0','release 0','close','retire','rotate'];
const ops=['publish','close','retire','rotate',...['acquire','stale','foreign','read','release'].flatMap(op=>readers.map(i=>op+' '+i))];
let seed=0x26a0cafe,index=0,s;
const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
function step(line){
 const [op,arg]=line.split(' '),i=Number(arg),b=1<<i;
 if(op==='reset'){s={domain:1,epoch:0,closed:false,ready:false,issued:0,pins:0,current:null,previous:null,value:0};return 'RESET';}
 if(op==='publish'&&!s.closed&&!s.ready){s.epoch++;s.ready=true;s.issued=0;s.previous=s.current;s.current=[s.domain,s.epoch];s.value=i;return 'OK';}
 if(op==='close'){s.closed=true;return 'OK';}
 if(op==='retire'&&s.ready&&!s.pins&&(s.closed||s.issued===255)){s.ready=false;s.issued=0;return 'OK';}
 if(op==='rotate'&&s.closed&&!s.ready){s.domain++;s.epoch=0;s.closed=false;return 'OK';}
 if(op==='acquire'||op==='stale'||op==='foreign'){
  const t=op==='acquire'?s.current:op==='stale'?s.previous:null;
  if(t&&t[0]===s.domain&&t[1]===s.epoch&&s.ready&&!s.closed&&!(s.issued&b)){s.issued|=b;s.pins|=b;return 'OK';}
 }
 if(op==='read'&&(s.pins&b))return String(s.value+7);
 if(op==='release'&&(s.pins&b)){s.pins&=~b;return 'OK';}
 return 'DENIED';
}
function emit(line){const result=step(line);console.log(process.argv[2]==='--operations'?line:`${index}|${line}|${result}`);index++;}
for(let n=0;n<256;n++){
 emit('reset');
 for(let i=0;i<256;i++){
  let op=i<prefix.length?prefix[i]:ops[(next()>>>16)%ops.length];
  if(op==='publish')op+=' '+(n*4096+i*8);
  emit(op);
 }
}
if(index!==65792)throw Error('coverage');

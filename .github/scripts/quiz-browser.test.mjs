import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
const root=resolve(process.env.ATTO_QUIZ_STATIC_ROOT||fileURLToPath(new URL('../../',import.meta.url)));
const driver=`
try {
 const $=id=>document.getElementById(id);
 const check=(v,m)=>{if(!v)throw Error(m)};
 const count=Number($('bar').max);
 check(count>=237&&count===questions.length,'question count');
 check(document.querySelector('#welcome > p:not(.eyebrow)').textContent.startsWith(count+' questions'),'advertised question count');
 check(new Set(questions.map(q=>q.prompt)).size===count,'unique questions');
 check(!$('welcome').hidden && $('game').hidden,'welcome before play');
 $('start').click();
 check($('welcome').hidden && !$('game').hidden,'start opens quiz');
 const tiers=['Easy','Intermediate','Advanced'];
 const checkTierOrder=()=>{let last=0;for(const q of questions){const tier=q.level,rank=tiers.indexOf(tier);check(rank>=last,'question difficulty order');last=rank;}check(new Set(questions.map(q=>q.level)).size===tiers.length,'all difficulty tiers present');};
 checkTierOrder();
 check(getComputedStyle(document.body).backgroundColor==='rgb(43, 49, 57)','dark gray page background');
 check(parseFloat(getComputedStyle(document.querySelector('.quiz')).fontSize)>=18,'larger default quiz text');
 check(questions.filter(q=>q.correct.length>1).length>=100,'multiple-answer coverage');
 check(questions.filter(q=>q.marbles).length>=21,'marble diagram coverage');
 check(new Set(questions.map(q=>q.diagram)).size===count,'distinct walkthroughs');
 for(const [prefix,total] of [['How does an Atto actor differ',4],['Go advises',3],
  ['A server checks 100 delivery prices',2],['Checkout starts a task to save a receipt',2],
  ['Checkout needs the current cart total',3],['A payment request arrives',3],
  ['An ordinary (non-serial) Atto actor',3],
  ['What are the basic differences between an Atto actor and an Atto task',2],
  ['An app must resize 50 photos',2],['Swift and Atto both have actors',3],
  ['A Java team uses Akka',2],['A customer lookup might find nobody',2]]){
  const q=questions.find(q=>q.prompt.startsWith(prefix));
  check(q?.level==='Easy' && q.correct.length===total,'easy multi-answer question: '+prefix);
 }
 const launcher=questions.find(q=>q.prompt.includes('atto run') && q.prompt.includes('from source'));
 check(launcher && launcher.correct.some(choice=>choice.includes('attoc')),'atto run answer names attoc');
 const rootQuestion=questions.find(q=>q.prompt.includes('first top-level supervisor'));
 check(rootQuestion?.correct.some(answer=>answer.includes('runtime creates the root') && answer.includes('request to register Orders')),'lazy root creation trigger');
 for(const q of questions){
  check(!/(^|[^a-z])(?:worker|carrier)s?(?! (?:threads?|processes|process|actors?)(?![a-z]))(?![a-z])/i.test(JSON.stringify(q)),'identify the thread, process or actor in '+q.prompt);
  const choices=[...q.correct,...q.alternatives];
  if([...choices,q.explanation].some(text=>text.includes('logical invocation stack'))){
   check([...choices,q.explanation].some(text=>/logical invocation stacks?[*]/.test(text)) &&
     q.explanation.includes('\\n\\n* A logical invocation stack'),'invocation stack footnote for '+q.prompt);
  }
  check(q.correct.length && q.alternatives.length && choices.length>=3,'answer groups for '+q.prompt);
  check(choices.every(x=>x.trim()) && new Set(choices).size===choices.length,'unique choices for '+q.prompt);
 }
 function checkPaths(id,question,reveal){
  const rows=[...$(id).children], lines=question.diagram.split('\\n');
  check(rows.length===lines.length && rows.length>=2,'diagram paths for '+question.prompt);
  rows.forEach((row,index)=>{
   const cells=[...row.children];
   const [start,step,end]=lines[index].slice(2).split(' → ');
   check(cells.length===3 && cells[0].textContent===start.slice(2,-2) &&
     cells[1].textContent===step.slice(1,-1) && cells[2].textContent===(reveal?end:'?'),'path content '+index);
   check(new Set(cells.map(x=>getComputedStyle(x).color)).size===3,'distinct diagram colors');
  });
  check(document.documentElement.scrollWidth<=innerWidth,'page overflow for '+question.prompt);
 }
 $('check').click();check($('feedback').textContent.includes('Choose'),'empty answer');
 check($('back').disabled,'first back disabled');
 for(let n=0;n<count;n++){
  check($('progress').textContent==='Question '+(n+1)+' of '+count,'progress');
  $('hint-box').open=true;check($('clue').textContent.length>0,'hint');
  const q=questions[n], choices=[...q.correct,...q.alternatives];
  check($('explanation-box').hidden&&!$('text-diagram').children.length,'solution hidden before grading');
  check(!$('marble-diagram'),'timeline hidden until grading');
  checkPaths('hint-diagram',q,false);
  if(q.correct.length===1){
   const answer=q.correct[0].toLowerCase();
   const labels=[...$('hint-diagram').querySelectorAll('strong,em')];
   check(labels.every(el=>el.textContent.trim().toLowerCase()!==answer),'hint reveals answer for '+q.prompt);
  }
  const sample=hintSamples.find(([pattern])=>pattern.test(q.prompt))?.[1];
  check($('hint-code').hidden===!sample,'hint sample visibility');
  if(sample){check($('hint-code').textContent===sample,'hint sample content');check($('hint-code').querySelector('.syntax-keyword'),'hint syntax highlighting');}
  const inputs=[...$('options').querySelectorAll('input')];
  if(choices.includes('checkpoint!'))check([...$('options').querySelectorAll('code')].some(x=>x.textContent==='checkpoint!'),'inline code checkpoint');
  if(choices.some(x=>x.includes('.attoi')))check([...$('options').querySelectorAll('code')].some(x=>x.textContent==='.attoi'),'inline code attoi option');
  if(choices.some(x=>x.includes('set p <- bob;')))check([...$('options').querySelectorAll('code')].some(x=>x.textContent==='set p <- bob;'),'inline code rebind arrow');
  const multi=q.correct.length>1;
  check($('options').querySelector('legend').textContent===(multi?'Choose your answer Select all that apply.':'Choose your answer'),'answer legend');
  check($('hint').hidden===multi,'no duplicate instructions');
  check(inputs.length===choices.length,'all options rendered');
  check($('difficulty').textContent==='Level: '+difficultyLabels[q.level],'difficulty follows question');
  for(const input of inputs){
    check(input.type===(q.correct.length>1?'checkbox':'radio'),'input type');
    const label=input.nextElementSibling.textContent;
    check(choices.includes(label),'rendered choice');
    if(q.correct.includes(label))input.click();
  }
  $('check').click();check($('feedback').textContent.startsWith('Correct!'),'score '+n);
  check(!$('explanation-box').hidden&&$('explanation').textContent.length>0,'explanation');
  $('explanation-box').open=true;
  check($('explanation').textContent===q.explanation,'explanation matches question');
  checkPaths('text-diagram',q,true);
  if(q===launcher){
    for(const id of ['question','clue','options','explanation','text-diagram']){
      check($(id).textContent.includes('attoc'),'atto run names attoc in '+id);
    }
  }
  const timeline=$('marble-diagram');
  check(!!timeline===!!q.marbles,'timeline visibility');
  if(timeline){
    check(timeline.caption.textContent===q.marbles.title,'timeline caption');
    const lanes=[...timeline.tBodies[0].rows];
    check(lanes.length===q.marbles.lanes.length,'timeline lane count');
    lanes.forEach((lane,index)=>{
      check(lane.cells.length===timeline.tHead.rows[0].cells.length,'aligned time steps');
      check(JSON.stringify([...lane.cells].map(c=>c.textContent))===JSON.stringify(q.marbles.lanes[index]),'timeline events');
      check(lane.querySelectorAll('span').length===q.marbles.lanes[index].slice(1).filter(Boolean).length,'one marble per event');
    });
    check(timeline.scrollWidth<=timeline.clientWidth+1,'timeline fits '+q.prompt);
  }
  check($('difficulty').querySelector('.level-'+q.level.toLowerCase()),'level styling');
  check($('tenant-process').hidden===(q.graphic!=='tenant-process'),'single process diagram visibility');
  if(q.graphic==='tenant-process')check(document.querySelectorAll('#tenant-process .actor-pair > div').length===2,'two tenants inside one process');
  if(q.graphic)check(!$(q.graphic).hidden,'supplementary graphic');
  check(!!$('placement-tables')===!!q.example?.startsWith('| '),'table visibility');
  if($('placement-tables')){
    const actual=[...$('placement-tables').querySelectorAll('tr')].map(row=>[...row.cells].map(c=>c.textContent));
    const expected=q.example.split('\\n').filter(line=>line && !line.startsWith('| ---'))
      .map(line=>line.slice(1,-1).split('|').map(value=>value.trim()));
    check(JSON.stringify(actual)===JSON.stringify(expected),'example table content for '+q.prompt);
  }
  check(!!$('supervision-tree')===!!q.example?.startsWith('- '),'tree visibility');
  for(const name of ['actor','rebind'])check($(name+'-diagram').hidden===(q.figure!==name),'supplementary figure');
  if(n===0){check(!$('edit').hidden,'edit available');$('edit').click();check(!$('check').disabled&&$('edit').hidden&&$('next').hidden,'editing unlocks');check([...$('options').querySelectorAll('input:checked')].length===q.correct.length,'edit preserves selections');$('check').click();check($('feedback').textContent.startsWith('Correct!'),'recheck correct');}
  const order=inputs.map(x=>x.value).join(',');
  $('next').click();
  if(n===0){$('back').click();check($('feedback').textContent.startsWith('Correct!'),'back restores feedback');check([...$('options').querySelectorAll('input')].map(x=>x.value).join(',')===order,'back preserves order');check($('check').disabled,'no double scoring');$('next').click();}
 }
 check(!$('result').hidden&&$('score').textContent.includes(count+' / '+count),'final score');
 const beforeRetry=questions.map(q=>q.prompt).join('|'),random=Math.random;
 Math.random=()=>0;$('retry').click();Math.random=random;
 check(!$('welcome').hidden && $('game').hidden,'retry returns to welcome');
 $('start').click();
 check(!$('game').hidden&&$('bar').value===0,'restart');
 checkTierOrder();
 check(questions.map(q=>q.prompt).join('|')!==beforeRetry,'retry reshuffles within tiers');
 for(let n=0;n<count;n++){
  const q=questions[n], inputs=[...$('options').querySelectorAll('input')];
  const right=inputs.filter(x=>q.correct.includes(x.nextElementSibling.textContent));
  // Edit redraws the choices in their original shuffled order.
  const clickChoice=x=>$('options').querySelectorAll('input')[Number(x.value)].click();
  const wrong=inputs.find(x=>!right.includes(x));
  clickChoice(wrong);
  $('check').click();
  check($('feedback').classList.contains('feedback-wrong'),'incorrect answer');
  check($('options').querySelectorAll('.choice-missed').length===right.length,'missed answers');
  check($('options').querySelector('.choice-wrong .choice-text'),'wrong choice');
  if(right.length>1){
   $('edit').click();
   clickChoice(wrong);
   clickChoice(right[0]);
   $('check').click();
   check($('feedback').classList.contains('feedback-partial'),'incomplete set');
   $('edit').click();
   clickChoice(wrong);
   for(const x of right.slice(1))clickChoice(x);
   $('check').click();
   check($('feedback').classList.contains('feedback-partial'),'extra incorrect choice');
   $('edit').click();
   clickChoice(wrong);
   $('check').click();
   check($('feedback').textContent==='Correct!','partial corrected');
  }
  $('next').click();
 }
 check($('score').textContent.startsWith(questions.filter(q=>q.correct.length>1).length+' / '),'score after edits');
 document.body.dataset.quizTest='PASS';
}catch(e){document.body.dataset.quizTest='FAIL';document.body.append(document.createTextNode(e.stack));}
`;
for(const width of [360,500,1100])test('Chromium completes quiz, diagrams, scoring and restart at '+width+'px',async t=>{
 const files=new Map();
 for(const [path,type] of [['quiz/index.html','text/html'],['quiz/quiz.js','text/javascript'],['quiz/quiz.css','text/css'],['quiz/actor-execution.svg','image/svg+xml'],['quiz/tenant-security.svg','image/svg+xml'],['quiz/rebind.svg','image/svg+xml'],['assets/site.css','text/css']]){
  let bytes=await readFile(join(root,path));
  if(path==='quiz/index.html')bytes=Buffer.from(bytes.toString().replace('</body>','<script defer src="driver.js"></script></body>'));
  files.set('/'+path,[bytes,type]);
 }
 files.set('/quiz/driver.js',[driver,'text/javascript']);
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const item=files.get(path==='/quiz/'?'/quiz/index.html':path);
  if(!item){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':item[1]});res.end(item[0]);
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 t.after(()=>new Promise(ok=>server.close(ok)));
 const profile=await mkdtemp(join(tmpdir(),'atto-quiz-'));
 try{
  const {stdout}=await run(process.env.CHROME_BIN||'google-chrome',['--headless','--window-size='+width+',900','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--user-data-dir='+profile,'--dump-dom','http://127.0.0.1:'+server.address().port+'/quiz/'],{timeout:30000,maxBuffer:1024*1024});
  assert.match(stdout,/data-quiz-test="PASS"/,stdout.slice(-3000));
 }finally{await rm(profile,{recursive:true,force:true})}
});

// Independent bounded expected decision corpus. Not a compiler or proof of lowering.
const permutations=['abc','acb','bac','bca','cab','cba'];
const tags=[1,2,3,0];
const reverse=s=>[...s].reverse().join('');
const row=(...values)=>process.stdout.write(values.join('\t')+'\n');
for(const channel of ['THROW','RAISE'])for(const a of permutations)for(const d of permutations)for(let split=0;split<=3;split++)for(const emitted of tags)for(const handled of tags){
  row('E',channel,a,d,split,emitted,handled,Number((emitted===1||emitted===2)&&emitted===handled&&reverse(a)===d));
}
for(const a of permutations)for(const b of permutations)for(const d of permutations)for(const tag of [1,2])row('J',a,b,d,tag,Number(a===b&&reverse(a)===d));
for(const channel of ['PANIC','CANCEL'])for(const a of permutations)for(const d of permutations)row('T',channel,a,d,Number(reverse(a)===d));

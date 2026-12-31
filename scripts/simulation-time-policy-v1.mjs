// Source-free timing arithmetic and eligibility oracle; NOT a guest scheduler.
function ns(v){if(typeof v!=="bigint"||v<0n||v>9223372036854775807n)throw new RangeError("invalid nanoseconds");return v}

function simTime(origin,elapsed,num=1n,den=1n){ns(origin);ns(elapsed);ns(num);ns(den);if(num===0n||den===0n)throw new RangeError("invalid scale");return ns(origin+elapsed*num/den)}

function periodic(epoch,period,index,deadline){ns(epoch);ns(period);ns(index);ns(deadline);if(period===0n||deadline===0n)throw new RangeError("invalid timing");const release=ns(epoch+period*index);return {release,deadline:ns(release+deadline)}}

function due(epoch,period,next,now,policy,cap){ns(epoch);ns(period);ns(next);ns(now);if(period===0n||!Number.isInteger(cap)||cap<1||cap>1024||!["catch-up","skip","coalesce","stop"].includes(policy))throw new RangeError("invalid backlog policy");let release=ns(epoch+period*next);if(now<release)return {indices:[],next,omitted:0n,stopped:false};const last=(now-epoch)/period;const count=last-next+1n;let indices=[],omitted=0n;if(policy==="stop"&&count>1n)return {indices,next,omitted,stopped:true};if(policy==="catch-up"){const n=count<BigInt(cap)?count:BigInt(cap);for(let i=0n;i<n;i++)indices.push(next+i);return {indices,next:ns(next+n),omitted,stopped:false}}if(policy==="skip"||policy==="coalesce"){indices=[last];omitted=count-1n}else indices=[next];return {indices,next:ns(last+1n),omitted,stopped:false}}

function pickEdf(jobs,now,domain){ns(now);const ids=new Set();let eligible=[];for(const j of jobs){ns(j.release);ns(j.deadline);ns(j.sequence);if(typeof j.id!=="string"||!j.id||ids.has(j.id)||j.deadline<j.release)throw new RangeError("invalid job");ids.add(j.id);if(j.domain===domain&&j.ready===true&&j.release<=now)eligible.push(j)}eligible.sort((a,b)=>a.deadline<b.deadline?-1:a.deadline>b.deadline?1:a.sequence<b.sequence?-1:a.sequence>b.sequence?1:a.id<b.id?-1:a.id>b.id?1:0);return eligible[0]?.id??null}

function missed(now,deadline,completed=false){ns(now);ns(deadline);return completed?now>deadline:now>=deadline}
export {simTime, periodic, due, pickEdf, missed};

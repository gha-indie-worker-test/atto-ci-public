using Ores.Net.Runtime;
using Channel = Ores.Net.Runtime.SelectableI64Channel;
using Probe = Ores.Net.Runtime.SelectableI64Channel.PolicyCombinationProbe;
using Config = Ores.Net.Runtime.ReadyPolicyStateV1.Config;

static void Check(bool ok)
{
    if (!ok) throw new InvalidOperationException("combination wait oracle mismatch");
}
static Channel[] Make() => [new(2),new(2)];
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(0,0,0,0,1),2,f);
    w.Begin();cs[0].TryWrite(11);Check(w.Dirty&&w.Pump(0).Status==Probe.Kind.Miss);
    Check(cs[0].Count==1&&f.PendingTickets==1);
    cs[1].TryWrite(22);Check(w.Dirty&&w.Pump(0).Values[1].Value==22);
    Check(f.Executing==0&&f.PendingTickets==0&&cs.All(c=>c.PendingReaders==0));
}
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(1,10,0,0,0),2,f);
    foreach(var c in cs)Check(c.TryWrite(1)&&c.TryWrite(2));
    w.Begin();Check(w.Pump(0).Status==Probe.Kind.Value);
    w.Begin();Check(w.Pump(0).NextTick==10);
    var stale=w.Deadline!;Check(w.Cancel());
    w.Begin();w.Pump(0);var token=w.Deadline!;
    Check(!w.NotifyDeadline(stale,10)&&!w.NotifyDeadline(token,9)&&!w.Dirty);
    Check(w.NotifyDeadline(token,10)&&!w.NotifyDeadline(token,10)&&w.Dirty);
    Check(cs.All(c=>c.Count==1)&&w.Pump(10).Status==Probe.Kind.Value);
    w.Begin();w.Pump(10);cs[1].Close();
    Check(w.Dirty&&w.Pump(10).Status==Probe.Kind.Exhausted);
}
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(0,0,0,0,0),2,f);
    w.Begin();Check(f.Advance(1));foreach(var c in cs)c.TryWrite(1);
    Check(!w.Dirty&&w.Pump(0).Status==Probe.Kind.Cancelled&&cs.All(c=>c.Count==1));
    Check(cs.All(c=>c.PendingReaders==0));
}
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(0,0,0,0,0),2,f);
    foreach(var c in cs)Check(c.TryWrite(1)&&c.TryWrite(2));
    bool observed=false,held=false;
    var sub=cs[0].SubscribeWritable(_=>{
        observed=cs.All(c=>c.Count==1);held=!f.Advance(1)&&f.Executing==1;
        f.Close();Check(!f.RetirementReady);
    });
    w.Begin();Check(w.Pump(0).Status==Probe.Kind.Value&&observed&&held&&f.RetirementReady);
    Check(sub.Close());
}
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    var p=new Probe(cs,2,new Config(0,0,0,0,1),2);
    foreach(var c in cs)c.TryWrite(1);
    using var lease=f.TryClaim(f.Register(1))!;
    Check(f.Close());
    Check(p.TryReadClaimed(0,f,lease).Status==Probe.Kind.Cancelled);
    Check(cs.All(c=>c.Count==1)&&!f.RetirementReady);
    lease.Dispose();Check(f.RetirementReady);
}
// STOP races with group commit on a different thread. The fence gate must
// give one complete linearization; no partial read and no premature retirement.
int committedRaces=0,cancelledRaces=0;
for(int race=0;race<256;race++){
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    var p=new Probe(cs,2,new Config(0,0,0,0,1),2);
    Check(cs[0].TryWrite(41)&&cs[1].TryWrite(42));
    using var lease=f.TryClaim(f.Register(1))!;
    using var start=new Barrier(2);
    var stopper=Task.Factory.StartNew(()=>{
        if(!start.SignalAndWait(TimeSpan.FromSeconds(5)))throw new TimeoutException();
        Check(f.Close());
        Check(!f.RetirementReady); // main owns the lease until the join
    },TaskCreationOptions.LongRunning);
    Check(start.SignalAndWait(TimeSpan.FromSeconds(5)));
    var result=p.TryReadClaimed(0,f,lease);
    stopper.GetAwaiter().GetResult();
    Check(f.Closed&&f.Executing==1&&!f.RetirementReady);
    if(result.Status==Probe.Kind.Value){
        Check(result.Values.Count==2&&result.Values[0].Value==41&&result.Values[1].Value==42);
        Check(cs.All(c=>c.Count==0));
        Check(p.TryRead(0).Status==Probe.Kind.Exhausted);
        committedRaces++;
    }else{
        Check(result.Status==Probe.Kind.Cancelled&&cs.All(c=>c.Count==1));
        // Standalone host probe demonstrates no credit was charged by STOP.
        Check(p.TryRead(0).Status==Probe.Kind.Value&&cs.All(c=>c.Count==0));
        cancelledRaces++;
    }
    lease.Dispose();Check(f.RetirementReady);
}
Check(committedRaces+cancelledRaces==256);
Console.WriteLine($"NET_STOP_RACE_PASS total=256 committed={committedRaces} cancelled={cancelledRaces}");
long traces=0,edges=0;
for(int need=1;need<=2;need++)
for(int seq=0;seq<32768;seq++){
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,need,new Config(1,2,0,0,2),2,f);
    Queue<long>[] q=[new(),new()];bool waiting=false;
    long now=0,last=-2;int count=0,digits=seq;
    var tokens=new List<PolicyCombinationWaitV1.DeadlineToken>();
    for(int j=0;j<5;j++,digits/=8){
        int action=digits%8;
        if(action==0)now++;
        else if(action<=2){int i=action-1;long v=2L*j+i;bool ok=q[i].Count<2;
            Check(cs[i].TryWrite(v)==ok);if(ok)q[i].Enqueue(v);}
        else if(action==3&&!waiting){w.Begin();waiting=true;}
        else if(action==4&&waiting){
            var r=w.Pump(now);var ready=new List<int>();
            for(int i=0;i<2;i++)if(q[i].Count!=0&&ready.Count<need)ready.Add(i);
            if(count==2){Check(r.Status==Probe.Kind.Exhausted);waiting=false;}
            else if(now-last<2)Check(r.Status==Probe.Kind.Miss&&r.NextTick==last+2);
            else if(ready.Count<need)Check(r.Status==Probe.Kind.Miss);
            else{
                Check(r.Status==Probe.Kind.Value&&r.Values.Count==need);
                for(int k=0;k<need;k++){int i=ready[k];Check(r.Values[k].Index==i&&r.Values[k].Value==q[i].Dequeue());}
                last=now;count++;waiting=false;
            }
            if(w.Deadline is {} t)tokens.Add(t);
        }else if(action==5){Check(w.Cancel()==waiting);waiting=false;}
        else if(action>=6&&tokens.Count!=0)w.NotifyDeadline(action==6?tokens[0]:tokens[^1],now);
        Check(w.Waiting==waiting&&f.PendingTickets==(waiting?1:0)&&f.Executing==0);
        for(int i=0;i<2;i++)Check(cs[i].Count==q[i].Count&&cs[i].PendingReaders==(waiting?1:0));
        edges++;
    }
    w.Dispose();Check(f.PendingTickets==0&&cs.All(c=>c.PendingReaders==0));traces++;
}
Check(traces==65536&&edges==327680);
Console.WriteLine($"NET_COMBINATION_WAIT_PASS traces={traces} transitions={edges}");

 // Cross-thread producers only signal readiness; only Pump commits.
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(0,0,0,0,0),2,f);
    w.Begin();Check(w.Readiness.IsCompleted);
    Check(w.Pump(0).Status==Probe.Kind.Miss);
    var receipt=w.Readiness;
    Check(!receipt.IsCompleted&&ReferenceEquals(receipt,w.Readiness));
    var producer=new Thread(()=>{Check(cs[0].TryWrite(41));});
    producer.Start();Check(producer.Join(TimeSpan.FromSeconds(5)));
    Check(receipt.IsCompletedSuccessfully&&w.Dirty&&cs[0].Count==1);
    Check(w.Pump(0).Status==Probe.Kind.Miss);
    var second=w.Readiness;
    Check(!second.IsCompleted&&!ReferenceEquals(receipt,second));
    Check(cs[1].TryWrite(42));
    Check(second.IsCompletedSuccessfully&&w.Pump(0).Status==Probe.Kind.Value);
    w.Begin();Check(w.Pump(0).Status==Probe.Kind.Miss);
    var retired=w.Readiness;Check(!retired.IsCompleted&&w.Cancel());
    Check(retired.IsCompletedSuccessfully);
    w.Begin();Check(w.Pump(0).Status==Probe.Kind.Miss);
    var fresh=w.Readiness;Check(!fresh.IsCompleted&&!ReferenceEquals(retired,fresh));
    Check(w.Cancel()&&fresh.IsCompletedSuccessfully);
}
{
    var cs=Make();var f=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(1,10,0,0,0),2,f);
    foreach(var c in cs)Check(c.TryWrite(1)&&c.TryWrite(2));
    w.Begin();Check(w.Pump(0).Status==Probe.Kind.Value);
    w.Begin();Check(w.Pump(0).NextTick==10);
    var token=w.Deadline!;var ready=w.Readiness;
    Check(!ready.IsCompleted&&!w.NotifyDeadline(token,9)&&!ready.IsCompleted);
    var producer=new Thread(()=>Check(w.NotifyDeadline(token,10)));
    producer.Start();Check(producer.Join(TimeSpan.FromSeconds(5)));
    Check(ready.IsCompletedSuccessfully&&cs.All(c=>c.Count==1));
    Check(w.Pump(10).Status==Probe.Kind.Value);
}
Console.WriteLine("NET_COMBINATION_ADVISORY_READINESS_PASS");

 // One real shared timer drives two logical waits, but never consumes a channel.
{
    var timer=new PolicyCombinationTimerQueueV1(2);
    var a=Make();var b=Make();
    using var x=new PolicyCombinationWaitV1(a,2,new Config(1,50_000_000,0,0,0),2,new SelectContinuationFence(maxTickets:1));
    using var y=new PolicyCombinationWaitV1(b,2,new Config(1,75_000_000,0,0,0),2,new SelectContinuationFence(maxTickets:1));
    foreach(var c in a.Concat(b))Check(c.TryWrite(41)&&c.TryWrite(42));
    long now=timer.Now;
    x.Begin();y.Begin();Check(x.Pump(now).Status==Probe.Kind.Value&&y.Pump(now).Status==Probe.Kind.Value);
    x.Begin();y.Begin();Check(x.Pump(now).NextTick==now+50_000_000&&y.Pump(now).NextTick==now+75_000_000);
    var tx=x.Deadline!;var ty=y.Deadline!;var rx=x.Readiness;var ry=y.Readiness;
    timer.Arm(x,tx);timer.Arm(y,ty);
    Check(rx.Wait(TimeSpan.FromSeconds(5))&&ry.Wait(TimeSpan.FromSeconds(5)));
    Check(timer.Now>=ty.Tick&&a.Concat(b).All(c=>c.Count==1));
    Check(x.Pump(timer.Now).Status==Probe.Kind.Value&&y.Pump(timer.Now).Status==Probe.Kind.Value);
    timer.DisposeAsync().AsTask().GetAwaiter().GetResult();
    Check(timer.Outstanding==0);
    timer.DisposeAsync().AsTask().GetAwaiter().GetResult();
}
{
    var timer=new PolicyCombinationTimerQueueV1(1);
    var cs=Make();
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(1,30_000_000_000,0,0,0),2,new SelectContinuationFence(maxTickets:1));
    foreach(var c in cs)Check(c.TryWrite(1)&&c.TryWrite(2));
    long now=timer.Now;w.Begin();Check(w.Pump(now).Status==Probe.Kind.Value);
    w.Begin();w.Pump(now);var old=w.Deadline!;var oldReg=timer.Arm(w,old);
    bool duplicate=false;
    try {timer.Arm(w,old);} catch(InvalidOperationException){duplicate=true;}
    Check(duplicate&&timer.Outstanding==1);
    var other=Make();
    using(var v=new PolicyCombinationWaitV1(other,2,new Config(1,30_000_000_000,0,0,0),2,new SelectContinuationFence(maxTickets:1))){
        foreach(var c in other)Check(c.TryWrite(1)&&c.TryWrite(2));
        v.Begin();Check(v.Pump(now).Status==Probe.Kind.Value);
        v.Begin();v.Pump(now);
        bool full=false;try{timer.Arm(v,v.Deadline!);}catch(InvalidOperationException){full=true;}
        Check(full&&timer.Outstanding==1&&v.Cancel());
    }
    Check(oldReg.Cancel()&&!oldReg.Cancel()&&timer.Outstanding==0&&w.Cancel());
    w.Begin();w.Pump(now);var fresh=w.Deadline!;var receipt=w.Readiness;
    bool stale=false;try{timer.Arm(w,old);}catch(InvalidOperationException){stale=true;}
    Check(stale&&!ReferenceEquals(old,fresh));
    var freshReg=timer.Arm(w,fresh);Check(!oldReg.Cancel()&&timer.Outstanding==1);
    timer.DisposeAsync().AsTask().GetAwaiter().GetResult();
    Check(timer.Outstanding==0&&!freshReg.Cancel()&&!receipt.IsCompleted);
    Check(w.Cancel()&&receipt.IsCompletedSuccessfully);
    bool closed=false;try{timer.Arm(w,fresh);}catch(ObjectDisposedException){closed=true;}
    Check(closed);
}
Console.WriteLine("NET_COMBINATION_SHARED_PHYSICAL_TIMER_PASS");

 // Existing public owner remains thread-affine; only trusted internal construction
 // permits serialized migration. The busy gate covers callback publication too.
{
    var cs=Make();
    var fence=new SelectContinuationFence(maxTickets:1);
    using var w=new PolicyCombinationWaitV1(cs,2,new Config(0,0,0,0,0),2,fence,true);
    void OnCarrier(Action action){
        Exception? failure=null;
        var t=new Thread(()=>{try{action();}catch(Exception e){failure=e;}});
        t.Start();Check(t.Join(TimeSpan.FromSeconds(5)));if(failure is not null)throw failure;
    }
    OnCarrier(()=>{w.Begin();Check(w.Pump(0).Status==Probe.Kind.Miss);});
    Check(cs[0].TryWrite(41)&&cs[1].TryWrite(42));
    bool rejected=false, reentrant=false;
    using var entered=new ManualResetEventSlim();
    using var release=new ManualResetEventSlim();
    Check(cs[0].TryWrite(43)&&cs[1].TryWrite(44));
    var sub=cs[0].SubscribeWritable(_=>{
        try{w.Cancel();}catch(InvalidOperationException){reentrant=true;}
        entered.Set();
        Check(release.Wait(TimeSpan.FromSeconds(5)));
    });
    Exception? error=null;
    var owner=new Thread(()=>{try{Check(w.Pump(0).Status==Probe.Kind.Value);}catch(Exception e){error=e;}});
    owner.Start();
    try{
        Check(entered.Wait(TimeSpan.FromSeconds(5)));
        try{w.Cancel();}catch(InvalidOperationException){rejected=true;}
    }finally{release.Set();}
    Check(owner.Join(TimeSpan.FromSeconds(5)));if(error is not null)throw error;
    Check(rejected&&reentrant&&fence.PendingTickets==0&&fence.Executing==0);
    sub.Close();
    OnCarrier(()=>{w.Begin();Check(w.Pump(1).Status==Probe.Kind.Value);});
    Check(cs.All(x=>x.Count==0));
}
{
    var cs=Make();using var w=new PolicyCombinationWaitV1(cs,2,new Config(0,0,0,0,0),2,new SelectContinuationFence(maxTickets:1));
    bool rejected=false;var t=new Thread(()=>{try{w.Begin();}catch(InvalidOperationException){rejected=true;}});
    t.Start();Check(t.Join(TimeSpan.FromSeconds(5))&&rejected&&!w.Waiting);
}
Console.WriteLine("NET_COMBINATION_SERIALIZED_CARRIER_PASS");

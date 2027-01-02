using Ores.Net.Runtime;
using Channel = Ores.Net.Runtime.SelectableI64Channel;
using Probe = Ores.Net.Runtime.SelectableI64Channel.PolicyCombinationProbe;
using Config = Ores.Net.Runtime.ReadyPolicyStateV1.Config;

static void Check(bool ok)
{
    if (!ok) throw new InvalidOperationException("combination oracle mismatch");
}
static Channel[] Make() => [new(2),new(2),new(2)];
{
    var cs=Make();var p=new Probe(cs,3,new Config(0,0,0,0,1),3);
    Check(cs[0].TryWrite(11)&&cs[1].TryWrite(22));
    Check(p.TryRead(0).Status==Probe.Kind.Miss&&cs[0].Count==1&&cs[1].Count==1);
    Check(cs[2].TryWrite(33));
    var r=p.TryRead(0);
    Check(r.Status==Probe.Kind.Value&&r.Values.Count==3&&r.Values[2].Value==33);
    Check(p.TryRead(0).Status==Probe.Kind.Exhausted);
}
{
    var cs=Make();var p=new Probe(cs,2,new Config(1,10,0,0,0),3);
    foreach(var c in cs)Check(c.TryWrite(1)&&c.TryWrite(2));
    bool observed=false,reentry=false;
    var sub=cs[0].SubscribeWritable(subscription=>{
        observed=cs[0].Count==1&&cs[1].Count==1&&cs[2].Count==2;
        try{_ = p.TryRead(0).Values.Count;}catch(InvalidOperationException){reentry=true;}
    });
    var r=p.TryRead(0);
    Check(r.Status==Probe.Kind.Value&&r.Values.Count==2&&observed&&reentry&&sub.Close());
    Check(p.TryRead(9).NextTick==10&&cs[0].Count==1&&cs[1].Count==1);
    Check(p.TryRead(10).Values.Count==2);
}
{
    var cs=Make();var p=new Probe(cs,3,new Config(0,0,0,0,1),3);
    Check(cs[0].TryWrite(1)&&cs[1].TryWrite(2));cs[2].Close();
    Check(p.TryRead(0).Status==Probe.Kind.Exhausted&&cs[0].Count==1&&cs[1].Count==1);
    bool rejected=false;try{_ = new Probe([cs[0],cs[0]],2,new Config(0,0,0,0,0),3);}
    catch(ArgumentException){rejected=true;}Check(rejected);
}
long traces=0,transitions=0;
for(int need=1;need<=3;need++)
for(int seq=0;seq<32768;seq++){
    var cs=Make();var p=new Probe(cs,need,new Config(1,2,0,0,2),3);
    Queue<long>[] q=[new(),new(),new()];bool[] closed=new bool[3];
    long now=0,last=-2;int count=0,digits=seq;
    for(int j=0;j<5;j++,digits/=8){
        int action=digits%8;
        if(action==0)now++;
        else if(action<=3){int i=action-1;long v=j*3L+i;bool ok=!closed[i]&&q[i].Count<2;
            Check(cs[i].TryWrite(v)==ok);if(ok)q[i].Enqueue(v);}
        else if(action<=6){int i=action-4;Check(cs[i].Close()==!closed[i]);closed[i]=true;}
        else{
            var selected=new List<int>();int possible=0;
            for(int i=0;i<3;i++){
                if(q[i].Count!=0||!closed[i])possible++;
                if(q[i].Count!=0&&selected.Count<need)selected.Add(i);
            }
            var r=p.TryRead(now);
            if(count==2)Check(r.Status==Probe.Kind.Exhausted);
            else if(now-last<2)Check(r.Status==Probe.Kind.Miss&&r.NextTick==last+2);
            else if(selected.Count<need)Check(r.Status==(possible<need?Probe.Kind.Exhausted:Probe.Kind.Miss));
            else{
                Check(r.Status==Probe.Kind.Value&&r.Values.Count==need);
                for(int k=0;k<need;k++){int i=selected[k];Check(r.Values[k].Index==i&&r.Values[k].Value==q[i].Dequeue());}
                last=now;count++;
            }
        }
        for(int i=0;i<3;i++)Check(cs[i].Count==q[i].Count&&cs[i].PendingReaders==0);
        transitions++;
    }
    traces++;
}
for(int race=0;race<128;race++){
    var a=new Channel(2);var b=new Channel(2);Check(a.TryWrite(11)&&b.TryWrite(22));
    using var ready=new CountdownEvent(2);using var start=new ManualResetEventSlim(false);
    using var done=new CountdownEvent(2);using var again=new ManualResetEventSlim(false);
    var first=new Probe.Outcome[2];var second=new Probe.Outcome[2];
    void Drive(int i){
        var p=new Probe(i==0?[a,b]:[b,a],2,new Config(0,0,0,0,1),3);
        ready.Signal();if(!start.Wait(TimeSpan.FromSeconds(5)))throw new TimeoutException();
        first[i]=p.TryRead(0);done.Signal();
        if(!again.Wait(TimeSpan.FromSeconds(5)))throw new TimeoutException();
        second[i]=p.TryRead(1);
    }
    var x=Task.Factory.StartNew(()=>Drive(0),TaskCreationOptions.LongRunning);
    var y=Task.Factory.StartNew(()=>Drive(1),TaskCreationOptions.LongRunning);
    try{
        Check(ready.Wait(TimeSpan.FromSeconds(5)));start.Set();
        Check(done.Wait(TimeSpan.FromSeconds(5)));Check(a.Count==0&&b.Count==0);
        Check(a.TryWrite(33)&&b.TryWrite(44));
    }finally{start.Set();again.Set();Task.WaitAll(x,y);}
    int w=first[0].Status==Probe.Kind.Value?0:1,l=1-w;
    Check(first[w].Status==Probe.Kind.Value&&first[w].Values.Count==2);
    Check(first[w].Values[0].Value==(w==0?11:22)&&first[w].Values[1].Value==(w==0?22:11));
    Check(first[l].Status==Probe.Kind.Miss&&second[w].Status==Probe.Kind.Exhausted);
    Check(second[l].Status==Probe.Kind.Value&&second[l].Values[0].Value==(l==0?33:44));
    Check(a.Count==0&&b.Count==0);
}
Check(traces==98304&&transitions==491520);
Console.WriteLine($"NET_COMBINATION_PASS traces={traces} transitions={transitions} races=128");

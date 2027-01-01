using Ores.Net.Runtime;
using R=Ores.Net.Runtime.PoolRetirementRegistryV1;
using System.Threading;

internal static class Program
{
    static R Make()=>new(3,24,8,16);
    static void Check(bool ok){if(!ok)throw new Exception("registry invariant");}
    static void Deny(Action action){try{action();}catch(InvalidOperationException){return;}throw new Exception("expected denial");}
    static void Finish(R.WorkHandle w){w.Run(b=>b[0]=42);Check(w.Settle((b,e)=>Check(e is null&&b[0]==42)) is null);}
    static void Main(string[] args){
        if(args.Length==1&&args[0]=="--heap-failure"){HeapFailure.Run();return;}
        if(args.Length!=0)throw new ArgumentException("unknown test argument");
        PhysicalTail.Run();
        ReceiptProduct.Run();
        int cases=0,completions=0,races=0;
        for(int mode=0;mode<16;mode++)for(int repeat=0;repeat<4;repeat++){
            var r=Make();var peer=Make();var p=r.Register(1,8);var q=r.Register(1,8);r.Register(1,8);
            var h=r.BeginHandler();var ph=peer.BeginHandler();var foreign=peer.Register(1,8);
            Deny(()=>r.Launch(foreign,h));Deny(()=>r.Launch(p,ph));Deny(()=>r.Register(1,1));
            var work=new[]{r.Launch(p,h),r.Launch(q,h)};
            Check(!r.TryRetire());Check(r.Close()&&!r.Close());Deny(()=>r.BeginHandler());Deny(()=>r.Launch(p,h));Deny(()=>r.Register(1,1));
            Check(work[(mode>>3)&1].RequestCancel());Check(!work[(mode>>3)&1].RequestCancel());
            Check(!r.TryRetire());Check(r.Observe().Pools.Select(x=>x.StorageBytes).SequenceEqual(new long[]{8,8,0}));
            for(int turn=0;turn<2;turn++){
                int i=(mode&1)==0?turn:1-turn;var w=work[i];w.Run(b=>b[0]=(byte)(17+i));
                using var entered=new ManualResetEventSlim();using var release=new ManualResetEventSlim();
                var injected=new Exception("callback fault");bool fail=(mode&(2<<i))!=0;
                var task=Task.Run(()=>w.Settle((b,e)=>{
                    entered.Set();Check(release.Wait(TimeSpan.FromSeconds(5)));Check(e is null&&b[0]==17+i);
                    if(fail)throw injected;
                }));
                try{
                    Check(entered.Wait(TimeSpan.FromSeconds(5)));Check(!r.TryRetire());
                    Check(r.Observe().Pools[i].Leased==1&&r.Observe().IoBytes>=8);
                    Deny(()=>w.Settle((b,e)=>{}));Deny(w.Dispose);
                }finally{release.Set();}
                Check(ReferenceEquals(task.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult(),fail?injected:null));w.Dispose();completions++;
            }
            Check(!r.TryRetire());Check(r.Observe().IoBytes==0&&r.Observe().Pools.All(x=>x.StorageBytes==0));
            r.FinishHandler(h);Check(r.TryRetire()&&r.TryRetire());Check(!peer.Observe().Retired);
            peer.FinishHandler(ph);peer.Close();Check(peer.TryRetire());cases++;
        }
        for(int i=0;i<128;i++){
            var r=new R(2,16,4,8);var p=r.Register(1,8);var h=r.BeginHandler();
            using var start=new ManualResetEventSlim();
            var reg=Task.Run(()=>{start.Wait();try{r.Register(1,8);return true;}catch(InvalidOperationException){return false;}});
            var launch=Task.Run(()=>{start.Wait();try{return r.Launch(p,h);}catch(InvalidOperationException){return null;}});
            var close=Task.Run(()=>{start.Wait();return r.Close();});start.Set();
            Check(close.GetAwaiter().GetResult());var w=launch.GetAwaiter().GetResult();
            Check(r.Observe().Pools.Length==(reg.GetAwaiter().GetResult()?2:1));Check(!r.TryRetire());
            Deny(()=>r.Register(1,1));Deny(()=>r.Launch(p,h));
            if(w is not null){Finish(w);w.Dispose();}
            r.FinishHandler(h);Check(r.TryRetire());races++;
        }
        var bounded=Make();try{bounded.Register(2,13);throw new Exception("budget");}catch(ArgumentOutOfRangeException){}
        Check(bounded.Observe().ReservedBytes==0);bounded.Register(2,12);bounded.Close();Check(bounded.TryRetire());
        var owner=Make();var token=owner.Register(1,8);var handler=owner.BeginHandler();
        var fault=new Exception("worker fault");using(var w=owner.Launch(token,handler)){w.Run(b=>throw fault);Check(w.Settle((b,e)=>Check(ReferenceEquals(e,fault))) is null);}
        owner.Launch(token,handler).Dispose();owner.FinishHandler(handler);owner.Close();Check(!owner.TryRetire());Check(owner.Observe().IoBytes==8&&owner.Observe().Pools[0].Quarantined==1);
        Check(cases==64&&completions==128&&races==128);
        Console.WriteLine("NET_MULTIPOOL_PASS cases=64 completions=128 admission_races=128 abandoned=1 worker_fault=1");
    }
}

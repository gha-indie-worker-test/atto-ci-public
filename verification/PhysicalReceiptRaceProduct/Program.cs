using R=Ores.Net.Runtime.PoolRetirementRegistryV1;
internal static class Program {
    static void Need(bool ok){if(!ok)throw new Exception("physical arbitration");}

    static void ObserverRaces(){
        for(int round=0;round<128;round++){
            var r=new R(1,8,2,8,1);var p=r.Register(1,8);var h=r.BeginHandler();
            var t=r.EnrollPhysical()??throw new Exception("receipt admission");
            using var w=r.Launch(p,h);w.Run(b=>b[0]=42);r.Close();r.FinishHandler(h);
            using var entered=new ManualResetEventSlim();using var release=new ManualResetEventSlim();
            var result=Task.Run(()=>w.Settle((b,e)=>{
                entered.Set();Need(release.Wait(TimeSpan.FromSeconds(5)));Need(e is null&&b[0]==42);
            }));
            try{
                Need(entered.Wait(TimeSpan.FromSeconds(5)));Need(r.SettlePhysical(t));Need(!r.TryRetire());
                var s=r.Observe();Need(!s.Retired&&s.Work==1&&s.IoBytes==8&&s.Pools[0].Leased==1&&s.Pools[0].StorageBytes==8);
                Need(s.PhysicalLive==0&&s.PhysicalCancelled==0&&s.PhysicalQuarantine==0&&!s.PhysicalFailed);
            }finally{release.Set();Need(result.Wait(TimeSpan.FromSeconds(5)));}
            Need(result.Result is null&&r.TryRetire());
            var done=r.Observe();Need(done.Retired&&done.Work==0&&done.IoBytes==0&&done.Pools[0].StorageBytes==0);
            Need(!r.SettlePhysical(t));
        }
        foreach(bool quarantine in new[]{false,true})for(int round=0;round<128;round++){
            var r=new R(1,8,2,8,1);var t=r.EnrollPhysical()??throw new Exception("receipt admission");
            Need(r.CancelPhysical(t));r.Close();Need(!r.TryRetire());using var gate=new ManualResetEventSlim();
            var terminal=Task.Run(()=>{Need(gate.Wait(TimeSpan.FromSeconds(5)));return quarantine?r.QuarantinePhysical(t):r.SettlePhysical(t);});
            var observer=Task.Run(()=>{Need(gate.Wait(TimeSpan.FromSeconds(5)));bool done=r.TryRetire();
                if(done){var s=r.Observe();Need(s.Retired&&s.PhysicalLive==0&&s.PhysicalCancelled==0&&s.PhysicalQuarantine==0&&!s.PhysicalFailed);}return done;});
            gate.Set();Need(Task.WaitAll(new Task[]{terminal,observer},TimeSpan.FromSeconds(5)));Need(terminal.Result);
            if(quarantine)Need(!observer.Result);
            Need(r.TryRetire()==!quarantine&&r.TryRetire()==!quarantine&&r.Observe().Retired==!quarantine);
            Need(!r.SettlePhysical(t)&&!r.QuarantinePhysical(t));
        }
        Console.WriteLine("RETIREMENT_OBSERVER_PASS callback=128 terminal=256");
    }

    static void Main(){
        ObserverRaces();
        for(int round=0;round<256;round++){
            var r=new R(1,8,2,8,2);
            var old=r.EnrollPhysical()!;Need(old is not null&&r.SettlePhysical(old));
            var t=r.EnrollPhysical()!;var peer=r.EnrollPhysical()!;Need(t is not null&&peer is not null);
            r.Close();using var gate=new ManualResetEventSlim();
            var c=Task.Run(()=>{Need(gate.Wait(TimeSpan.FromSeconds(5)));return r.CancelPhysical(t!);});
            var s=Task.Run(()=>{Need(gate.Wait(TimeSpan.FromSeconds(5)));return r.SettlePhysical(t!);});
            var q=Task.Run(()=>{Need(gate.Wait(TimeSpan.FromSeconds(5)));return r.QuarantinePhysical(t!);});
            gate.Set();Need(Task.WaitAll(new Task[]{c,s,q},TimeSpan.FromSeconds(5)));
            bool settled=s.Result,quarantined=q.Result;
            Need(settled!=quarantined&&!r.SettlePhysical(old!)&&!r.TryRetire());
            var snap=r.Observe();Need(snap.PhysicalLive==1&&snap.PhysicalCancelled==0&&snap.PhysicalQuarantine==(quarantined?1:0)&&snap.PhysicalFailed==quarantined);
            Need(!r.CancelPhysical(t!)&&!r.SettlePhysical(t!)&&!r.QuarantinePhysical(t!));
            Need(r.SettlePhysical(peer!)==settled&&r.TryRetire()==settled);
        }
        Console.WriteLine("PHYSICAL_RACE_PRODUCT_PASS races=256 stale=256 peer=256");
    }
}

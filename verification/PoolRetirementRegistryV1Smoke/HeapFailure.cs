using R=Ores.Net.Runtime.PoolRetirementRegistryV1;

// Dedicated process. Explicitly refresh the heap limit for both CLR and NativeAOT.
internal static class HeapFailure
{
    static void Check(bool ok){if(!ok)throw new Exception("heap failure invariant");}
    internal static void Run()
    {
        AppContext.SetData("GCHeapHardLimit", (ulong)64*1024*1024);
        GC.RefreshMemoryLimit();
        Console.WriteLine($"HEAP_LIMIT observed={GC.GetGCMemoryInfo().TotalAvailableMemoryBytes}");
        Check(GC.GetGCMemoryInfo().TotalAvailableMemoryBytes<=64L*1024*1024);
        const int extent=16*1024*1024;
        var r=new R(2,8L*extent+8,5,8L*extent+8,1);
        var peer=r.Register(1,8);var h=r.BeginHandler();var ticket=r.EnrollPhysical()!;
        Check(ticket is not null&&r.CancelPhysical(ticket));
        using var active=r.Launch(peer,h);active.Run(b=>b[0]=73);
        var before=r.Observe();bool oom=false;
        try{r.Register(8,extent);}catch(OutOfMemoryException){oom=true;}
        if(!oom)throw new Exception("bounded heap unexpectedly admitted 128 MiB");
        var after=r.Observe();
        Check(before.Pools.SequenceEqual(after.Pools));
        Check((before with {Pools=after.Pools})==after);
        var retry=r.Register(2,extent);Check(r.Observe().ReservedBytes==2L*extent+8);
        using var w=r.Launch(retry,h);w.Run(b=>{Check(b.Length==extent&&b[0]==0);b[0]=19;});
        Check(r.Close());r.FinishHandler(h);Check(!r.TryRetire());
        Check(active.Settle((b,e)=>Check(e is null&&b[0]==73)) is null);
        Check(w.Settle((b,e)=>{Check(e is null&&b[0]==19);Check(!r.TryRetire());Check(r.Observe().Pools[1].StorageBytes==2L*extent);}) is null);
        Check(!r.TryRetire());Check(r.Observe().Pools[1].StorageBytes==0);
        Check(r.SettlePhysical(ticket!));Check(r.TryRetire()&&r.TryRetire());
        Console.WriteLine("NET_POOL_HEAP_FAILURE_PASS actual_oom=1 retry=1 physical_fence=1");
    }
}

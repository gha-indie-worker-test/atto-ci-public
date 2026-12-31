internal static class OwnerCompletionContended
{
    private const int Warm=1024, Count=10000;
    private static void Check(bool ok){if(!ok)throw new InvalidOperationException("contended invariant");}
    private static object? control;
    private static void Bench(int cap,int n){
        var p=new OwnerCompletionPump(cap);using var barrier=new Barrier(n+1);
        var stamps=new long[n*Count];var latency=new long[n*Count];var alloc=new long[n+1];var retries=new long[n];
        var reserveBytes=new long[n];var completeBytes=new long[n];long dispatchBytes=0,startTick=0;
        bool diagnostic=Environment.GetEnvironmentVariable("ATTO_ALLOC_ATTRIBUTION")=="1";
        bool poll=Environment.GetEnvironmentVariable("ATTO_OWNER_POLL")=="1";
        bool measured=false;
        long callbackBytes=0,emptyPolls=0;
        int wait= poll?0:10000;
        OwnerCompletionPump.Outcome DrainOne(Action<ulong> cb){
            long start=System.Diagnostics.Stopwatch.GetTimestamp();
            while(true){
                var outcome=p.RunOne(wait,cb);
                if(!poll||outcome!=OwnerCompletionPump.Outcome.Timeout)return outcome;
                if(measured)emptyPolls++;
                Check(System.Diagnostics.Stopwatch.GetElapsedTime(start).TotalSeconds<10);
                Thread.Yield();
            }
        }
        var seen=new int[n];var workers=new Thread[n];int pos=0;
        long epoch=System.Diagnostics.Stopwatch.GetTimestamp();
        long Ticks()=>System.Diagnostics.Stopwatch.GetTimestamp()-epoch;
        double scale=1e9/System.Diagnostics.Stopwatch.Frequency;
        Action<ulong> callback=v=>{
            long cb0=diagnostic&&measured?GC.GetAllocatedBytesForCurrentThread():-1;
            int id=(int)(v>>32),seq=(int)(uint)v;Check(id>=0&&id<n&&seen[id]++==seq);
            if(measured){Check(seq<Count);long dt=Ticks()-stamps[id*Count+seq];Check(dt>=0);latency[pos++]=(long)(dt*scale);}
            if(cb0>=0)callbackBytes+=GC.GetAllocatedBytesForCurrentThread()-cb0;
        };
        for(int i=0;i<n;i++){
            int id=i;
            workers[i]=new Thread(()=>{
                for(int phase=0;phase<2;phase++){
                    bool m=phase==1;long rejected=0;
                    if(m)barrier.SignalAndWait();
                    long before=GC.GetAllocatedBytesForCurrentThread();
                    for(int seq=0;seq<(m?Count:Warm);seq++){
                        long r0=diagnostic&&m?GC.GetAllocatedBytesForCurrentThread():-1;
                        var t=p.Reserve();while(t is null){rejected++;Thread.Yield();t=p.Reserve();}
                        if(r0>=0)reserveBytes[id]+=GC.GetAllocatedBytesForCurrentThread()-r0;
                        if(m){stamps[id*Count+seq]=Ticks();Check(stamps[id*Count+seq]>=startTick);}
                        long c0=diagnostic&&m?GC.GetAllocatedBytesForCurrentThread():-1;
                        Check(p.Complete(t,((ulong)id<<32)|(uint)seq));
                        if(c0>=0)completeBytes[id]+=GC.GetAllocatedBytesForCurrentThread()-c0;
                    }
                    long after=GC.GetAllocatedBytesForCurrentThread();
                    if(m){alloc[id]=after-before;retries[id]=rejected;}
                    barrier.SignalAndWait();
                }
            }){IsBackground=true};workers[i].Start();
        }
        for(int i=0;i<n*Warm;i++)Check(DrainOne(callback)==OwnerCompletionPump.Outcome.Ran);
        foreach(int x in seen)Check(x==Warm);Array.Clear(seen);measured=true;
        barrier.SignalAndWait();
        long start=Ticks();startTick=start;
        barrier.SignalAndWait();
        long before=GC.GetAllocatedBytesForCurrentThread();
        for(int i=0;i<n*Count;i++){
            long d0=diagnostic?GC.GetAllocatedBytesForCurrentThread():-1;
            Check(DrainOne(callback)==OwnerCompletionPump.Outcome.Ran);
            if(d0>=0)dispatchBytes+=GC.GetAllocatedBytesForCurrentThread()-d0;
        }
        long elapsed=(long)((Ticks()-start)*scale),after=GC.GetAllocatedBytesForCurrentThread();
        alloc[n]=after-before;barrier.SignalAndWait();foreach(var w in workers)w.Join();
        foreach(int x in seen)Check(x==Count);Check(pos==n*Count&&elapsed>0);
        p.Seal();Check(p.RunOne(0,callback)==OwnerCompletionPump.Outcome.Drained);
        Array.Sort(latency);long total=0,rejectedTotal=0;foreach(long x in alloc)total+=x;foreach(long x in retries)rejectedTotal+=x;
        if(diagnostic){long r=0,c=0;foreach(long x in reserveBytes)r+=x;foreach(long x in completeBytes)c+=x;
            Check(total>=r+c+dispatchBytes&&dispatchBytes>=callbackBytes);
            Console.WriteLine(FormattableString.Invariant($"DOTNET_DISPATCH_ATTR mode={(poll?"poll":"blocking")} producers={n} capacity={cap} dispatch_other={dispatchBytes-callbackBytes} callback={callbackBytes} empty_polls={emptyPolls}"));
            Console.WriteLine(FormattableString.Invariant($"DOTNET_ALLOC_ATTR producers={n} capacity={cap} reserve_retry={r} complete={c} dispatch_callback={dispatchBytes} residual={total-r-c-dispatchBytes} total={total}"));}
        long Percentile(int q)=>latency[(latency.Length*q+99)/100-1];
        Console.WriteLine(FormattableString.Invariant($"DOTNET_OWNER_CONTENDED producers={n} capacity={cap} completions={n*Count} elapsed_ns={elapsed} retry_attempts={rejectedTotal} p50_ns={Percentile(50)} p95_ns={Percentile(95)} p99_ns={Percentile(99)} allocated_bytes={total}"));
    }
    public static void Run(){
        long before=GC.GetAllocatedBytesForCurrentThread();System.Threading.Volatile.Write(ref control,new byte[4096]);
        Check(GC.GetAllocatedBytesForCurrentThread()>before);
        foreach(int cap in new[]{8,64})foreach(int n in new[]{1,2,4,8,16})Bench(cap,n);
        Console.WriteLine("DOTNET_OWNER_CONTENDED_PASS cases=10 completions=620000");
    }
}

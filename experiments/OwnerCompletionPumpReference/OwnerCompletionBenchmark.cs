internal static class OwnerCompletionBenchmark
{
    private static void Check(bool b){if(!b)throw new InvalidOperationException("benchmark invariant");}
    private static void Bench(int cap){
        var p=new OwnerCompletionPump(cap);ulong observed=0;Action<ulong> cb=v=>observed=v;
        void Cycle(ulong v){var t=p.Reserve();Check(t is not null&&p.Complete(t,v));Check(p.RunOne(0,cb)==OwnerCompletionPump.Outcome.Ran&&observed==v);}
        const int rounds=200000,samples=20000;
        for(int i=0;i<32768;i++)Cycle((ulong)i);
        long start=System.Diagnostics.Stopwatch.GetTimestamp();
        for(int i=0;i<rounds;i++)Cycle((ulong)i);
        long elapsed=System.Diagnostics.Stopwatch.GetTimestamp()-start;
        double scale=1e9/System.Diagnostics.Stopwatch.Frequency;
        long[] times=new long[samples];
        for(int i=0;i<samples;i++){long t=System.Diagnostics.Stopwatch.GetTimestamp();Cycle((ulong)i);times[i]=(long)((System.Diagnostics.Stopwatch.GetTimestamp()-t)*scale);}
        Array.Sort(times);Check(elapsed>0&&times[0]>=0);
        p.Seal();Check(p.RunOne(0,cb)==OwnerCompletionPump.Outcome.Drained);
        Console.WriteLine(FormattableString.Invariant($"DOTNET_OWNER_BENCH capacity={cap} rounds={rounds} elapsed_ns={(long)(elapsed*scale)} samples={samples} p50_ns={times[9999]} p95_ns={times[18999]} p99_ns={times[19799]} max_ns={times[19999]}"));
    }
    public static void Run(){foreach(int c in new[]{1,8,64})Bench(c);Console.WriteLine("DOTNET_OWNER_BENCH_PASS capacities=3 rounds=600000 samples=60000");}
}

using System;
using System.Collections.Generic;
using System.Linq;

namespace Ores.Net.Compiler;

/// <summary>Experimental trusted-host one-entry exact frozen CIL session.
/// Package snapshots are immutable and must have been independently verified
/// by the host. Re-admit the whole dependency graph before every lookup.
/// No persisted artifact authority, general import profile or native AOT cache.
/// Returned arrays are defensive copies. Failure preserves the accepted entry.
/// </summary>
public sealed class FrozenCilSession
{
    private readonly object gate=new();
    private sealed record Pin(string Name,string Version,string Digest);
    private sealed record Entry(string Consumer,Pin[] Pins,byte[] Cil);
    private Entry? previous;
    private const int MaxBudget=4*1024*1024;
    private readonly int byteBudget;
    private int retainedBytes;
    public FrozenCilSession() : this(MaxBudget) {}
    public FrozenCilSession(int byteBudget)
    {
        if(byteBudget<0||byteBudget>MaxBudget)
            throw new ArgumentOutOfRangeException(nameof(byteBudget));
        this.byteBudget=byteBudget;
    }
    // Account UTF-8 consumer and pin fields plus CIL payload. Frontend
    // provider parse reuse and managed allocation overhead are separate.
    public int RetainedBytes { get { lock(gate) return retainedBytes; } }
    private static long Cost(string consumer,Pin[] pins,byte[] cil)
    {
        long bytes=System.Text.Encoding.UTF8.GetByteCount(consumer);
        foreach(var p in pins)
            bytes+=(long)System.Text.Encoding.UTF8.GetByteCount(p.Name)+
                System.Text.Encoding.UTF8.GetByteCount(p.Version)+
                System.Text.Encoding.UTF8.GetByteCount(p.Digest);
        return bytes+cil.LongLength;
    }
    private readonly OresStructuredParser.FrozenScalarSession frontend=new();
    public sealed record Build(byte[] Cil,bool Reused) {
        // Zero on an exact CIL hit; otherwise counts of provider parse work.
        // Consumer parsing and full current CFG verification still run on misses.
        public int ReparsedProviders {get;init;}
        public int ReusedProviders {get;init;}
    }
    public Build Compile(string consumer,IReadOnlyList<FrozenImportSnapshot> packages,bool cold=false)
    {
        lock(gate) {
            if(consumer is null||consumer.Length>65536||packages is null||packages.Count is <1 or >16)
                throw new FormatException("E_SOURCE_LIMIT: frozen scalar guest budget exceeded");
            var current=packages.ToArray();
            FrozenDependencyGraph.Verify(current);
            var pins=current.OrderBy(x=>x.Name,StringComparer.Ordinal)
                .Select(x=>new Pin(x.Name,x.Version,x.LockDigest)).ToArray();
            if(!cold&&previous is {} entry&&entry.Consumer==consumer&&entry.Pins.SequenceEqual(pins))
                return new((byte[])entry.Cil.Clone(),true);
            // Reuse only private compiler-produced provider parse results.
            // Full current CFG/linkage verification and CIL emission still run.
            var result=frontend.CompileCil(consumer,current,cold);
            var output=(byte[])result.Cil.Clone();
            long cost=Cost(consumer,pins,result.Cil);
            previous=cost<=byteBudget?new(consumer,pins,result.Cil):null;
            retainedBytes=cost<=byteBudget?(int)cost:0;
            return new(output,false) {
                ReparsedProviders=result.Reparsed,ReusedProviders=result.Reused
            };
        }
    }
}

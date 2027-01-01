using System;
namespace Atto.Cil.Compiler;

// Trusted compiler-owned facts, not a source verifier or runtime capability.
internal static class SharedReturnLifetimeV1
{
    internal enum Status { Accepted, Infeasible, UnprovenOrigin }
    internal sealed class Result
    {
        internal Status Outcome { get; }
        internal ulong OriginSlots { get; }
        private readonly ulong[] regions;
        internal ulong[] Regions => (ulong[])regions.Clone();
        internal Result(Status status, ulong[] values, ulong slots)
        { Outcome=status; regions=(ulong[])values.Clone(); OriginSlots=slots; }
    }
    private static ArgumentException Invalid() => new("E_LIFETIME_REGION_INPUT");
    internal static Result Instantiate(int points, int binders,
        ReadOnlySpan<int> inputs, int result, ReadOnlySpan<int> origins,
        ReadOnlySpan<(int Longer,int Shorter)> edges,
        ReadOnlySpan<ulong> required, ReadOnlySpan<ulong> allowed, ulong uses)
    {
        if(points<1||points>64||binders<1||binders>64||inputs.Length<1||inputs.Length>64||
            required.Length!=inputs.Length||allowed.Length!=inputs.Length||
            origins.Length<1||origins.Length>inputs.Length||edges.Length>4096||
            result<0||result>=binders) throw Invalid();
        ulong mask=ulong.MaxValue>>(64-points);
        if((uses&~mask)!=0)throw Invalid();
        for(int i=0;i<inputs.Length;i++)
            if(inputs[i]<0||inputs[i]>=binders||((required[i]|allowed[i])&~mask)!=0)throw Invalid();
        foreach(var (a,b) in edges)
            if(a<0||b<0||a>=binders||b>=binders)throw Invalid();
        ulong slots=0;
        foreach(int slot in origins){
            if(slot<0||slot>=inputs.Length)throw Invalid();
            ulong bit=1UL<<slot;
            if((slots&bit)!=0)throw Invalid();
            slots|=bit;
        }
        ulong reaches=1UL<<result;
        for(int pass=0;pass<binders;pass++){
            ulong old=reaches;
            foreach(var (a,b) in edges)
                if((reaches&(1UL<<b))!=0)reaches|=1UL<<a;
            if(old==reaches)break;
        }
        foreach(int slot in origins)
            if((reaches&(1UL<<inputs[slot]))==0)
                return new(Status.UnprovenOrigin,Array.Empty<ulong>(),0);
        ulong[] lower=new ulong[binders],upper=new ulong[binders];
        Array.Fill(upper,mask);
        for(int i=0;i<inputs.Length;i++){
            lower[inputs[i]]|=required[i]; upper[inputs[i]]&=allowed[i];
        }
        lower[result]|=uses;
        ulong[]? regions=LifetimeRegionsV1.Solve(points,lower,upper,edges);
        return regions is null ? new(Status.Infeasible,Array.Empty<ulong>(),0)
            : new(Status.Accepted,regions,slots);
    }
}

namespace Atto.Cil.Compiler;

// Geometry only; caller must establish live allocation identity, typed layout
// and complete index coverage. This type cannot grant borrowing authority.
internal sealed class IndexLoanLayoutV1
{
    private const ulong Cap = 1UL << 32;
    private readonly ulong b,n,s,o,w;
    private IndexLoanLayoutV1(ulong b,ulong n,ulong s,ulong o,ulong w)
    { this.b=b; this.n=n; this.s=s; this.o=o; this.w=w; }
    internal static IndexLoanLayoutV1? Create(ulong b,ulong n,ulong s,ulong o,ulong w)
    {
        if(n==0 || s==0 || w==0 || o>s || w>s-o || b>Cap || n>(Cap-b)/s)
            return null;
        return new(b,n,s,o,w);
    }
    internal (ulong Lo,ulong Hi)? FieldBytes(ulong i)
    {
        if(i>=n)return null;
        ulong lo=checked(b+i*s+o);
        return (lo,checked(lo+w));
    }
    private bool Valid(ulong lo,ulong hi)=>lo<hi && hi<=n;
    internal bool? RangesDisjoint(ulong lo,ulong hi,ulong l,ulong h)
    {
        if(!Valid(lo,hi)||!Valid(l,h))return null;
        return hi<=l||h<=lo;
    }
    // Same proven allocation, origin, stride, nominal layout and lifetime only.
    internal bool? FieldRangesDisjoint(ulong lo,ulong hi,ulong otherOffset,ulong otherWidth,ulong l,ulong h)
    {
        if(!Valid(lo,hi)||!Valid(l,h)||otherWidth==0||otherOffset>s||otherWidth>s-otherOffset)
            return null;
        return hi<=l||h<=lo||o+w<=otherOffset||otherOffset+otherWidth<=o;
    }
}

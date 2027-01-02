// HOST_ONLY candidate. No guest binding, actor-sharing authority, or allocator claim.
using System;
using System.Threading;
namespace AttoAtomicExperiment;
internal sealed class CheckedAtomicI64Cell
{
    private long value;
    internal CheckedAtomicI64Cell(long initial) { value = initial; }
    internal readonly record struct CompareExchange(bool Exchanged, long Observed);
    private static void Admit(bool permitted)
    {
        if (!permitted) throw new ArgumentOutOfRangeException("order");
    }
    // Full fences around an atomic read; all RMWs use Interlocked. The guest
    // memory-model refinement and hardware progress properties remain unproved.
    private long Read()
    {
        Thread.MemoryBarrier();
        long old = Interlocked.Read(ref value);
        Thread.MemoryBarrier();
        return old;
    }
    internal long Load(int order = 4)
    {
        Admit(order is 0 or 1 or 4);
        return Read();
    }
    internal void Store(long next, int order = 4)
    {
        Admit(order is 0 or 2 or 4);
        Interlocked.Exchange(ref value, next);
    }
    internal long Swap(long next, int order = 4)
    {
        Admit(order is >= 0 and <= 4);
        return Interlocked.Exchange(ref value, next);
    }
    internal CompareExchange Compare(long expected, long desired, int success = 4, int failure = 4)
    {
        Admit(success switch { 0 or 2 => failure == 0, 1 or 3 => failure is 0 or 1, 4 => failure is 0 or 1 or 4, _ => false });
        long observed = Interlocked.CompareExchange(ref value, desired, expected);
        return new CompareExchange(observed == expected, observed);
    }
    private long Checked(long delta, int order, bool subtract)
    {
        Admit(order is >= 0 and <= 4);
        long old = Read();
        while (true)
        {
            long next = subtract ? checked(old - delta) : checked(old + delta);
            long observed = Interlocked.CompareExchange(ref value, next, old);
            if (observed == old) return old;
            old = observed;
        }
    }
    internal long FetchAdd(long delta, int order = 4) => Checked(delta, order, false);
    internal long FetchSub(long delta, int order = 4) => Checked(delta, order, true);
    private long Bitwise(long mask, int order, int op)
    {
        Admit(order is >= 0 and <= 4);
        long old = Read();
        while (true)
        {
            long next = op switch { 0 => old & mask, 1 => old | mask, _ => old ^ mask };
            long observed = Interlocked.CompareExchange(ref value, next, old);
            if (observed == old) return old;
            old = observed;
        }
    }
    internal long FetchAnd(long mask, int order = 4) => Bitwise(mask, order, 0);
    internal long FetchOr(long mask, int order = 4) => Bitwise(mask, order, 1);
    internal long FetchXor(long mask, int order = 4) => Bitwise(mask, order, 2);
}

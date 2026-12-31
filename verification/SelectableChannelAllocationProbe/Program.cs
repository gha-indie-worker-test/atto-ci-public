using Ores.Net.Runtime;
using System.Runtime.CompilerServices;
using S = Ores.Net.Runtime.SelectableI64Channel.WriteStatus;
using R = Ores.Net.Runtime.SelectableI64Channel.ReadStatus;

static class Program
{
    private const int Warm = 32768, Count = 65536;
    private static void Check(bool ok) { if (!ok) throw new Exception("channel semantic mismatch"); }
    // Same method and callsites for warm and measured execution; no in-window
    // formatting, delegates, new arrays, or assertion exceptions on success.
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static long Exercise(int rounds)
    {
        var c = new SelectableI64Channel(2, 4);
        long[] pair = { long.MinValue, long.MaxValue };
        long[] oversized = { 1, 2, 3 };
        long before = GC.GetAllocatedBytesForCurrentThread();
        for (int i = 0; i < rounds; i++)
        {
            Check(c.TryReadResult().Status == R.WouldBlock);
            Check(c.TryWriteBatch(ReadOnlySpan<long>.Empty) == S.Written);
            Check(c.TryWriteBatch(oversized) == S.WouldBlock);
            Check(c.TryWriteResult(7) == S.Written);
            Check(c.TryWriteBatch(pair) == S.WouldBlock); // fits total capacity, not free slots
            Check(c.TryRead(out long v) && v == 7);
            Check(c.TryWriteBatch(pair) == S.Written);
            Check(c.TryWriteResult(9) == S.WouldBlock);
            Check(c.TryWriteBatch(pair) == S.WouldBlock); // full ring, non-oversized
            Check(c.TryRead(out v) && v == long.MinValue);
            Check(c.TryRead(out v) && v == long.MaxValue);
        }
        return GC.GetAllocatedBytesForCurrentThread() - before;
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static long Terminal(int rounds)
    {
        var c = new SelectableI64Channel(2, 4);
        long[] pair = { 7, 9 };
        Check(c.TryWriteBatch(pair) == S.Written);
        long before = GC.GetAllocatedBytesForCurrentThread();
        Check(c.Close());
        Check(c.TryRead(out long v) && v == 7);
        Check(c.TryRead(out v) && v == 9);
        for (int i = 0; i < rounds; i++)
        {
            Check(!c.Close());
            Check(c.TryWriteResult(11) == S.Closed);
            Check(c.TryWriteBatch(pair) == S.Closed);
            Check(c.TryWriteBatch(ReadOnlySpan<long>.Empty) == S.Closed);
            Check(c.TryReadResult().Status == R.Eof);
        }
        return GC.GetAllocatedBytesForCurrentThread() - before;
    }
    public static int Main()
    {
        long warm = Exercise(Warm), warmTerminal = Terminal(Warm);
        Console.WriteLine($"CHANNEL_WARMUP open_bytes={warm} closed_bytes={warmTerminal}");
        for (int i=0;i<4;i++)
        {
            long open = Exercise(Count), closed = Terminal(Count);
            Console.WriteLine($"CHANNEL_ALLOC_SAMPLE index={i} open_bytes={open} closed_bytes={closed}");
            if (open != 0 || closed != 0) return 1;
        }
        SelectableI64ChannelSelfTest.Run();
        Console.WriteLine("CHANNEL_ACTUAL_PASS histories=4662 transitions=17730 open_rounds=262144 closed_rounds=262144");
        return 0;
    }
}

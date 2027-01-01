using System.Buffers.Binary;

namespace Ores.Net.Runtime;

/// <summary>
/// Counters of a guest compiled with <c>oresnet compile-coverage-v1</c>. Ordinary guests never
/// refer to this class, so trimming removes it from their executables.
/// </summary>
public static class CoverageCountersV1
{
    public const int MaxSites = 65_536;
    private static readonly long[] Counters = new long[MaxSites];

    /// <summary>Counts one hit. Stops at 4,294,967,295; never allocates.</summary>
    public static void Hit(int site)
    {
        ref long counter = ref Counters[site];
        if (Volatile.Read(ref counter) < uint.MaxValue) Interlocked.Increment(ref counter);
    }

    /// <summary>Counts the missing else of a branch: a hit when its condition is false.</summary>
    public static void HitUnless(bool condition, int site)
    {
        if (!condition) Hit(site);
    }

    public static long Read(int site) => Math.Min(Volatile.Read(ref Counters[site]), uint.MaxValue);

    /// <summary>
    /// The receipt that atto-coverage reads: "ATTOCOV1", signal, entry status, entry result,
    /// count, then the counters, all little-endian 64-bit.
    /// </summary>
    public static byte[] Receipt(int count, long status, long result)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(count);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(count, MaxSites);
        var receipt = new byte[40 + 8 * count];
        "ATTOCOV1"u8.CopyTo(receipt);
        void Put(int slot, long value) => BinaryPrimitives.WriteInt64LittleEndian(receipt.AsSpan(8 * slot), value);
        Put(1, 0);
        Put(2, status);
        Put(3, result);
        Put(4, count);
        for (int i = 0; i < count; i++) Put(5 + i, Read(i));
        return receipt;
    }
}

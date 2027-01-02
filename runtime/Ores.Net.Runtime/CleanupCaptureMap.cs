using System;
using System.Numerics;

namespace Ores.Net.Runtime;

/// <summary>Checked scalar capture ordinal arithmetic. No frame or dispatch authority.</summary>
internal static class CleanupCaptureMap
{
    internal static bool TryPrefix(int count, out ulong mask)
    {
        if (count < 0 || count > 64) { mask = 0; return false; }
        mask = count == 64 ? ulong.MaxValue : (1UL << count) - 1UL;
        return true;
    }

    internal static bool Valid(int capacity, ulong mask) =>
        TryPrefix(capacity, out ulong limit) &&
        (mask & ~limit) == 0 && (mask & unchecked(mask + 1UL)) == 0;

    internal static int NextInit(int capacity, ulong mask)
    {
        if (!Valid(capacity, mask)) return -1;
        int count = BitOperations.PopCount(mask);
        return count < capacity ? count : -1;
    }

    internal static int NextDrop(int capacity, ulong mask) =>
        Valid(capacity, mask) ? BitOperations.PopCount(mask) - 1 : -1;

    internal static bool Complete(int capacity, ulong mask) =>
        Valid(capacity, mask) && NextInit(capacity, mask) == -1;
}

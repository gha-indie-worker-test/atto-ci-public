using System.Numerics;

// Host scalar ordinal helper; not a frame ownership or dispatch authority.
internal static class CleanupCaptureMap
{
    internal static bool TryPrefix(int count, ref ulong mask)
    {
        if (count < 0 || count > 64) return false;
        mask = count == 64 ? ulong.MaxValue : (1UL << count) - 1UL;
        return true;
    }
    internal static bool Valid(int capacity, ulong mask)
    {
        ulong limit = 0;
        return TryPrefix(capacity, ref limit) &&
            (mask & ~limit) == 0 && (mask & unchecked(mask + 1UL)) == 0;
    }
    internal static int NextInit(int capacity, ulong mask)
    {
        if (!Valid(capacity, mask)) return -1;
        int n = BitOperations.PopCount(mask);
        return n < capacity ? n : -1;
    }
    internal static int NextDrop(int capacity, ulong mask) =>
        Valid(capacity, mask) ? BitOperations.PopCount(mask) - 1 : -1;
    internal static bool Complete(int capacity, ulong mask)
    {
        ulong limit = 0;
        return TryPrefix(capacity, ref limit) && mask == limit;
    }
}

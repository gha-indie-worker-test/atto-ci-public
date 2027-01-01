using Ores.Net.Runtime;

long comparisons = 0;
void Compare(int cap, ulong mask)
{
    int n = 0;
    bool hole = false, valid = cap >= 0 && cap <= 64;
    for (int bit = 0; bit < 64; bit++)
    {
        if (((mask >> bit) & 1UL) != 0)
        {
            if (hole || bit >= cap) valid = false;
            n++;
        }
        else hole = true;
    }
    if (CleanupCaptureMap.Valid(cap, mask) != valid ||
        CleanupCaptureMap.NextInit(cap, mask) != (valid && n < cap ? n : -1) ||
        CleanupCaptureMap.NextDrop(cap, mask) != (valid ? n - 1 : -1) ||
        CleanupCaptureMap.Complete(cap, mask) != (valid && n == cap))
        throw new Exception($"capacity={cap} mask={mask}");
    comparisons++;
}
for (int cap = 0; cap <= 16; cap++)
    for (ulong mask = 0; mask < 65536; mask++) Compare(cap, mask);
for (int cap = 0; cap <= 64; cap++)
{
    ulong mask = 0;
    for (int k = 0; k <= cap; k++)
    {
        if (!CleanupCaptureMap.TryPrefix(k, out ulong prefix) || prefix != mask)
            throw new Exception("prefix");
        Compare(cap, mask);
        for (int bit = 0; bit < 64; bit++) Compare(cap, mask ^ (1UL << bit));
        if (k < cap) mask |= 1UL << k;
    }
}
foreach (int cap in new int[] { -1, 65, int.MinValue, int.MaxValue })
{
    Compare(cap, 0); Compare(cap, ulong.MaxValue);
    if (CleanupCaptureMap.TryPrefix(cap, out ulong mask) || mask != 0)
        throw new Exception("invalid count");
}
if (comparisons != 1253545) throw new Exception("coverage");
Console.WriteLine($"NET_CAPTURE_MAP_PARITY comparisons={comparisons}");

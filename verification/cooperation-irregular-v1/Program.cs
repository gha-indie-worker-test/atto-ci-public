using Ores.Net.Runtime;

static void Require(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}

foreach (int interval in new[] { 128, 512 })
{
    ulong edges = 0, polls = 0, resets = 0, batches = 0;
    for (uint seed = 1; seed <= 64; seed++)
    {
        uint rng = seed;
        uint Next()
        {
            rng ^= rng << 13;
            rng ^= rng >> 17;
            rng ^= rng << 5;
            return rng;
        }
        var meter = new ActorCooperationMeter(interval);
        ulong logical = 0;
        ulong expectedLocal = 0;
        int callbacks = 0;
        Action<ulong, bool> callback = (count, expired) =>
        {
            callbacks++;
            Require(count == expectedLocal, "callback count mismatch");
            Require(expired == (expectedLocal >= 512), "callback budget mismatch");
        };
        for (int turn = 0; turn < 1024; turn++)
        {
            var size = (int)(Next() % 1025);
            meter.BeginDispatch();
            resets++;
            expectedLocal = 0;
            Require(meter.Completed == 0 && meter.Phase == (int)(logical % (ulong)interval), "dispatch reset mismatch");
            int remaining = size;
            while (remaining > 0)
            {
                int work = Math.Min(remaining, 1 + (int)(Next() % (uint)interval));
                ulong before = logical;
                logical += (ulong)work;
                expectedLocal += (ulong)work;
                edges += (ulong)work;
                batches++;
                callbacks = 0;
                bool due = meter.CommitBatch(work, callback);
                bool expected = before / (ulong)interval != logical / (ulong)interval;
                Require(due == expected && callbacks == (expected ? 1 : 0), "poll phase mismatch");
                Require(meter.Completed == expectedLocal, "charge mismatch");
                Require(meter.Phase == (int)(logical % (ulong)interval), "phase mismatch");
                if (due) polls++;
                remaining -= work;
            }
        }
    }
    Require(edges > 0 && polls > 0 && resets == 65536 && batches > 0, "empty corpus");
    Console.WriteLine($"HOST_ONLY_BATCH_PARTITION_PASS interval={interval} edges={edges} polls={polls} resets={resets} batches={batches}");
}
var fenced = new ActorCooperationMeter();
int rejected = 0;
fenced.CommitBatch(128, (_, _) =>
{
    try { fenced.BeginDispatch(); } catch (InvalidOperationException) { rejected++; }
    try { fenced.CommitBatch(1, (_, _) => {}); } catch (InvalidOperationException) { rejected++; }
});
Require(rejected == 2 && fenced.Completed == 128, "reentrant meter mutation accepted");
try { fenced.CommitBatch(128, (_, _) => throw new ApplicationException("callback failure")); }
catch (ApplicationException) { }
fenced.BeginDispatch();
Require(fenced.Completed == 0 && fenced.Phase == 0, "callback failure stranded mutation fence");
Console.WriteLine("HOST_ONLY_REENTRANCY_AND_EXCEPTION_FENCE_PASS");

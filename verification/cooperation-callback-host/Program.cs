using Ores.Net.Runtime;

static class Program
{
    private sealed class CallbackFailure : Exception {}
    private static void Require(bool condition, string message)
    {
        if (!condition) throw new Exception(message);
    }

    static void Main()
    {
        long cases = 0;
        foreach (int interval in new[] { 128, 512 })
        for (int phase = 1; phase < interval; phase++)
        for (int tail = 0; tail <= phase; tail++)
        {
            var meter = new ActorCooperationMeter(interval);
            Require(!meter.CommitBatch(phase, (_, _) => throw new Exception("early poll")), "early poll");
            int calls = 0;
            bool threw = false;
            try
            {
                meter.CommitBatch(interval - phase + tail, (count, overdue) =>
                {
                    calls++;
                    Require(count == (ulong)(interval + tail), "charge must precede callback");
                    Require(overdue == (count >= 512), "overdue snapshot");
                    Require(meter.Phase == tail, "phase must precede callback");
                    bool deniedCharge = false, deniedReset = false;
                    try { meter.CommitBatch(1, (_, _) => {}); }
                    catch (InvalidOperationException) { deniedCharge = true; }
                    try { meter.BeginDispatch(); }
                    catch (InvalidOperationException) { deniedReset = true; }
                    Require(deniedCharge && deniedReset, "reentrant operation accepted");
                    throw new CallbackFailure();
                });
            }
            catch (CallbackFailure) { threw = true; }
            Require(threw && calls == 1, "callback attempt identity");
            Require(meter.Phase == tail && meter.Completed == (ulong)(interval + tail),
                "exception rolled back accounting");
            meter.BeginDispatch();
            Require(meter.Phase == tail && meter.Completed == 0, "redispatch phase lost");
            Require(meter.CommitBatch(interval - tail, (count, _) =>
            {
                calls++;
                Require(count == (ulong)(interval - tail), "redispatch local charge");
            }), "next boundary lost");
            Require(calls == 2 && meter.Phase == 0, "duplicate or omitted callback");
            cases++;
        }
        Require(cases == 139582, "incomplete phase census");
        Console.WriteLine($"CALLBACK_COMMIT_PASS cases={cases}");
    }
}

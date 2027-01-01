using Ores.Net.Runtime.Http;

internal static class StageOperationProbe
{
    internal static async Task Run()
    {
        string[] keys = ["ATTO_ROOT_CARRIERS", "ATTO_CONTROL_CARRIERS", "ATTO_SHARED_CARRIERS",
            "ATTO_ISOLATED_CARRIERS", "ATTO_SCHEDULER_RECEIPT"];
        var prior = keys.Select(Environment.GetEnvironmentVariable).ToArray();
        try
        {
            string?[] split = [null, "1", "2", "1", null];
            for (int i = 0; i < keys.Length; i++) Environment.SetEnvironmentVariable(keys[i], split[i]);
            await SourceHttpEnvironment.RunAsync(Verify, processIo: true).WaitAsync(TimeSpan.FromSeconds(15));
            await SourceHttpEnvironment.RunAsync(Cancel, processIo: true).WaitAsync(TimeSpan.FromSeconds(15));
        }
        finally
        {
            for (int i = 0; i < keys.Length; i++) Environment.SetEnvironmentVariable(keys[i], prior[i]);
        }
        Console.WriteLine("ATTO_NET_STAGE_OPERATION_DOMAIN_PASS");
    }

    private static async Task Cancel()
    {
        var parked = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        int retired = 0;
        var stage = SourceHttpEnvironment.SpawnStageActor(typeof(string), typeof(string),
            _ => new SourceStageBehavior(async mail =>
            {
                await mail.Await(mail.StartOperation(async () =>
                {
                    try
                    {
                        Task timer = SourceHttpEnvironment.SleepAsync(30_000);
                        parked.TrySetResult();
                        await timer;
                        return 1;
                    }
                    finally { Interlocked.Increment(ref retired); }
                }));
            }));
        var input = new SourcePullStream<string>(() => Task.FromResult(SourcePullItem<string>.Item("item")));
        var setup = SourceHttpEnvironment.ConnectActorPipe(input, stage);
        if (setup.Error is not null) throw new InvalidOperationException(setup.Error.Message);
        await parked.Task;
        stage.Stop();
        await stage.GetDone();
        if (Volatile.Read(ref retired) != 1 || (await setup.Value.GetDone()).Error is null)
            throw new InvalidOperationException("Canceled helper outlived its stage or returned success");
    }

    private static async Task Verify()
    {
        static void Shared(string where)
        {
            if (Thread.CurrentThread.Name?.StartsWith("ores-net-shared-", StringComparison.Ordinal) != true)
                throw new InvalidOperationException($"{where} escaped shared carriers to {Thread.CurrentThread.Name}");
        }
        // Match compiler lowering for a transferred stage argument and a
        // suspended helper. No output is emitted by this filtering stage.
        int calls = 0, reads = 0;
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var begin = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resumed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var stage = SourceHttpEnvironment.SpawnStageActor(typeof(string), typeof(string),
            _ => new SourceStageBehavior(async mail =>
            {
                Shared("receive");
                string result = await mail.Await(mail.StartOperation(mail.TakeValue<string>(), async item =>
                {
                    Shared("helper entry");
                    await Task.Yield();
                    Shared("helper yield");
                    entered.TrySetResult();
                    await begin.Task;
                    await SourceHttpEnvironment.Await(SourceHttpEnvironment.SleepAsync(10), null);
                    Shared("helper timer");
                    return item;
                }));
                Shared("receive resume");
                resumed.TrySetResult();
                if (result != (++calls).ToString()) throw new InvalidOperationException("Stage DATA reordered");
            }));
        var input = new SourcePullStream<string>(() => Task.FromResult(
            ++reads <= 3 ? SourcePullItem<string>.Item(reads.ToString()) : SourcePullItem<string>.End));
        var setup = SourceHttpEnvironment.ConnectActorPipe(input, stage);
        if (setup.Error is not null) throw new InvalidOperationException(setup.Error.Message);
        Task done = setup.Value.GetDone();
        await Task.WhenAny(entered.Task, done);
        if (entered.Task.IsCompleted)
        {
            if (Thread.CurrentThread.Name != "ores-net-control-1")
                throw new InvalidOperationException("Expected the only control worker");
            // Occupy this sole carrier until the shared stage's own timer
            // and receive continuation both complete, with a hard test bound.
            begin.TrySetResult();
            var elapsed = System.Diagnostics.Stopwatch.StartNew();
            while (!resumed.Task.IsCompleted && elapsed.ElapsedMilliseconds < 1500)
                Thread.SpinWait(64);
            if (!resumed.Task.IsCompleted)
                throw new InvalidOperationException("Stage is waiting for the occupied control carrier");
        }
        var outcome = await setup.Value.GetDone();
        stage.Stop();
        await stage.GetDone();
        if (outcome.Error is not null || calls != 3)
            throw new InvalidOperationException(outcome.Error?.Message ?? "Stage skipped DATA");
    }
}

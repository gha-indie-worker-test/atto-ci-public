using Ores.Net.Runtime;

internal static class VmMailRecordBudgetTests
{
    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("mail record budget: " + label);
    }

    private static void Denied(Action action)
    {
        try { action(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("expected mail record denial");
    }

    private static void VerifyOtherDispatchPaths()
    {
        var host = new OresVmHost(1, 1024, 1024 * 1024, 1);
        var t = host.CreateIsolate("dispatch", 1, 4,
            OresVmHost.IsolationMode.TrustedInProcess, 1024, 1, 1);
        host.Start(t);
        var actor = host.RegisterActor(t, 1);
        var scheduler = host.CreateTrustedScheduler();
        const string layout = "Counter|1:I";
        host.ConfigureNamedActorState(t, actor, "Counter", layout,
            new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });

        scheduler.Enqueue(t, actor);
        var continuation = scheduler.StartSegment(t, actor, layout, scope => {
            scope.AddInt64(0, 1);
            return true;
        });
        Require(continuation is not null, "segment suspended");
        Require(host.QueuedMailRecords(t) == (0, 0), "start-segment refunds receipt");
        Require(scheduler.ResumeSegment(t, actor, continuation!, scope => {
            scope.AddInt64(0, 1);
            return false;
        }) is null, "segment completed");
        Require(host.QueuedMailRecords(t) == (0, 0), "resume must not refund another receipt");

        scheduler.Enqueue(t, actor);
        var ran = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var pump = scheduler.RunPumpAsync(t, actor, layout,
            (_, _) => throw new Exception("unexpected data"),
            scope => { scope.AddInt64(0, 1); ran.TrySetResult(); return null; },
            (_, _) => throw new Exception("unexpected supervisor notice"), stop.Token);
        ran.Task.WaitAsync(stop.Token).GetAwaiter().GetResult();
        Require(host.QueuedMailRecords(t) == (0, 0), "pump refunds receipt");
        host.BeginShutdown(t);
        pump.WaitAsync(stop.Token).GetAwaiter().GetResult();
        host.RetireActor(t, actor);
        host.CompleteShutdown(t);
        host.Destroy(t);
    }

    public static void Run()
    {
        var host = new OresVmHost(2, 1024, 1024 * 1024, 3);
        var a = host.CreateIsolate("a", 2, 4, OresVmHost.IsolationMode.TrustedInProcess, 1024, 4, 2);
        var b = host.CreateIsolate("b", 2, 4, OresVmHost.IsolationMode.TrustedInProcess, 1024, 4, 2);
        host.Start(a); host.Start(b);
        var x = host.RegisterActor(a, 1);
        var y = host.RegisterActor(a, 2);
        var z = host.RegisterActor(b, 1);
        var scheduler = host.CreateTrustedScheduler();
        host.ConfigureNamedActorState(a, y, "Counter", "Counter|1:I",
            new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });

        host.SendActor(a, x, x.CurrentRef, Array.Empty<byte>());
        scheduler.Enqueue(a, y);
        Require(host.QueuedMailRecords(a) == (2, 2), "user and dispatch counted");
        Require(host.QueuedMail(a) == (0L, 0L), "empty records consume no byte credit");
        Denied(() => host.SendActor(a, x, x.CurrentRef, new byte[] { 1 }));
        Require(host.QueuedMail(a) == (0L, 0L), "failed admission does not charge bytes");
        host.SendActor(b, z, z.CurrentRef, new byte[] { 9 });
        Denied(() => scheduler.Enqueue(b, z));
        Require(host.QueuedMailRecords(b) == (1, 3), "aggregate ceiling across tenants");
        Require(!host.TryReceiveActor(a, y, out _), "user receive cannot consume dispatch");
        Require(host.QueuedMailRecords(a) == (2, 3), "failed receive leaves charge");
        Require(scheduler.DispatchNext(a, y, "Counter|1:I", scope => scope.AddInt64(0, 1)) == 1,
            "dispatch consumes one record");
        Require(host.QueuedMailRecords(a) == (1, 2), "dispatch refund");
        Require(host.TryReceiveActor(a, x, out var empty) && empty is { Length: 0 },
            "zero-byte user record consumed");
        Require(host.QueuedMailRecords(a) == (0, 1), "user refund");
        host.SendActor(a, x, x.CurrentRef, new byte[] { 1 });
        scheduler.Enqueue(a, x);
        host.BeginShutdown(a);
        Denied(() => scheduler.Enqueue(a, y));
        host.RetireActor(a, x);
        Require(host.QueuedMailRecords(a) == (0, 1), "retire discards both record kinds");
        Require(host.QueuedMail(a) == (0L, 1L), "retire refunds bytes");
        host.RetireActor(a, y);
        host.CompleteShutdown(a); host.Destroy(a);
        Require(host.QueuedMailRecords(b) == (1, 1), "peer charges retained");
        host.BeginShutdown(b); host.RetireActor(b, z);
        Require(host.QueuedMailRecords(b) == (0, 0), "final refund");
        host.CompleteShutdown(b); host.Destroy(b);
        VerifyOtherDispatchPaths();
        Console.WriteLine("PASS VmMailRecordBudgetTests");
    }
}

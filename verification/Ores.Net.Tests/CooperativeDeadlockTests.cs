using Ores.Net.Runtime;

internal static class CooperativeDeadlockTests
{
    private static void Require(bool condition, string message)
    {
        if (!condition) throw new Exception("Cooperative deadlock: " + message);
    }

    internal static async Task Run()
    {
        var limit = TimeSpan.FromSeconds(10);
        await using var scope = new OresTaskScope(maxProducers: 2, maxObservers: 4);
        var before = scope.Start(_ => ValueTask.FromResult(42L));
        await before.Retirement.WaitAsync(limit);
        var ready = scope.FromTask(before);
        var waits = new TaskCompletionSource<(OresFuture<long> Self, OresFuture<long> Queued)>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var received = new TaskCompletionSource<(long Self, long Queued)>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var activateDetached = new TaskCompletionSource(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var registeredDetached = new TaskCompletionSource(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var detachedWait = new TaskCompletionSource<Task<long>>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseNext = new TaskCompletionSource<long>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var current = scope.Start(async cancellation =>
        {
            var (self, queued) = await waits.Task.WaitAsync(cancellation);
            Require(await ready.AwaitAsync(cancellation) == 42, "ready same-scope await");
            // Creating an observer may precede the producer's completion.
            // Only a caller that explicitly registers a wait closes a cycle.
            var projected = queued.ObserveAsync(cancellation);
            Require(!projected.IsCompleted, "queued observer was not pending");
            var selfId = await RejectCycle(self, self.ProducerId, cancellation);
            var queuedId = await RejectCycle(queued, self.ProducerId, cancellation);
            detachedWait.SetResult(AwaitAfterProducerRetires(
                queued, activateDetached.Task, registeredDetached));
            received.TrySetResult((selfId, queuedId));
            return 7L;
        });
        var next = scope.Start(cancellation => new ValueTask<long>(releaseNext.Task.WaitAsync(cancellation)));
        var nextFuture = scope.FromTask(next);
        waits.SetResult((scope.FromTask(current), nextFuture));
        Require(await received.Task.WaitAsync(limit) == (current.ProducerId, next.ProducerId),
            "precise cycle identities");
        await current.Retirement.WaitAsync(limit);
        activateDetached.SetResult();
        var detached = await detachedWait.Task.WaitAsync(limit);
        await registeredDetached.Task.WaitAsync(limit);
        releaseNext.SetResult(9L);
        Require(await detached.WaitAsync(limit) == 9L, "retired context can observe a successor");
        Require(await nextFuture.AwaitAsync().WaitAsync(limit) == 9L, "queued producer completes");
    }

    private static async Task<long> AwaitAfterProducerRetires(
        OresFuture<long> future, Task activate, TaskCompletionSource registered)
    {
        await activate;
        Task<long> observation;
        try { observation = future.AwaitAsync(); }
        finally { registered.TrySetResult(); }
        return await observation;
    }

    private static async Task<long> RejectCycle(
        OresFuture<long> future, long waiter, CancellationToken cancellation)
    {
        try
        {
            _ = await future.AwaitAsync(cancellation);
        }
        catch (OresTaskDeadlockException error)
        {
            Require(error.WaitingProducerId == waiter && error.AwaitedProducerId == future.ProducerId,
                "typed cycle witness");
            return error.AwaitedProducerId;
        }
        throw new Exception("Expected task deadlock rejection");
    }
}

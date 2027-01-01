namespace Ores.Net.Runtime.Http;

/// <summary>`Future.all`, `Future.settle` and `future.map(f)`. They watch Futures
/// that have already started. Cancelling the new Future never cancels those.</summary>
public static class SourceFutures
{
    /// <summary>The values in input order, or the first failure as soon as it is seen.</summary>
    public static SourceTaskReady<TList> All<T, TList>(IEnumerable<SourceTaskReady<T>> futures, bool copies, Func<T[], TList> list)
    {
        Task<T>[] tasks = [.. futures.Select(future => future.Watch(copies))];
        return SourceHttpEnvironment.StartPending(async token =>
        {
            int left = tasks.Length;
            var ended = new TaskCompletionSource<Task<T>?>(TaskCreationOptions.RunContinuationsAsynchronously);
            if (left == 0) ended.SetResult(null);
            foreach (Task<T> task in tasks)
                _ = task.ContinueWith(done =>
                {
                    if (!done.IsCompletedSuccessfully) ended.TrySetResult(done);
                    else if (Interlocked.Decrement(ref left) == 0) ended.TrySetResult(null);
                }, CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
            if (await ended.Task.WaitAsync(token) is { } failed) await failed;
            return list(await Task.WhenAll(tasks));
        });
    }

    /// <summary>How one Future ended, as a value. A panic is not a value: the new Future fails with it.</summary>
    public static SourceTaskReady<TResult> Settle<T, TResult>(SourceTaskReady<T> future, bool copies,
        Func<T, TResult> ok, Func<GuestError, TResult> error) => Settle(future.Watch(copies), ok, error);

    public static SourceTaskReady<TResult> SettleVoid<TResult>(SourceVoidReady future, Func<TResult> ok, Func<GuestError, TResult> error) =>
        Settle(Returned(future.Watch()), _ => ok(), error);

    /// <summary>A new Future with what <paramref name="change"/> makes of the value.</summary>
    public static SourceTaskReady<TResult> Map<T, TResult>(SourceTaskReady<T> future, bool copies, Func<T, TResult> change)
    {
        Task<T> task = future.Watch(copies);
        return SourceHttpEnvironment.StartPending(async token => change(await task.WaitAsync(token)));
    }

    public static SourceVoidReady MapVoid<T>(SourceTaskReady<T> future, bool copies, Action<T> use) =>
        new(Map(future, copies, value => { use(value); return true; }));

    /// <summary>A new Future that ends as the one that <paramref name="next"/> returns.</summary>
    public static SourceTaskReady<TResult> FlatMap<T, TResult>(SourceTaskReady<T> future, bool copies, Func<T, SourceTaskReady<TResult>> next)
    {
        Task<T> task = future.Watch(copies);
        return SourceHttpEnvironment.StartPending(async token => await next(await task.WaitAsync(token)).Watch(copies: false).WaitAsync(token));
    }

    public static SourceVoidReady FlatMapVoid<T>(SourceTaskReady<T> future, bool copies, Func<T, SourceVoidReady> next)
    {
        Task<T> task = future.Watch(copies);
        return new(SourceHttpEnvironment.StartPending(async token => await Returned(next(await task.WaitAsync(token)).Watch()).WaitAsync(token)));
    }

    // Only the runtime makes one, so an error that merely says so is not a cancellation.
    private sealed class Cancelled() : GuestError("Cancelled", "cancelled");

    /// <summary>`outcome == Err(#cancelled)`.</summary>
    public static bool IsCancelled(GuestError error) => error is Cancelled;

    private static SourceTaskReady<TResult> Settle<T, TResult>(Task<T> task, Func<T, TResult> ok, Func<GuestError, TResult> error) =>
        SourceHttpEnvironment.StartPending(async token =>
        {
            T value;
            try { value = await task.WaitAsync(token); }
            catch (GuestThrowSignal failure) { return error(failure.Error); }
            // Only the end of the input is a value, not the end of whoever waits here.
            catch (OperationCanceledException) when (task.IsCanceled) { return error(new Cancelled()); }
            return ok(value);
        });

    private static async Task<bool> Returned(Task task)
    {
        await task;
        return true;
    }
}

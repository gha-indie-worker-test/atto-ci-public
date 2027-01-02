namespace Ores.Net.Runtime.Http;

/// <summary>What awaiting a task gives: its result or failure if there is one,
/// also when the waiting code was told to stop meanwhile. Otherwise that code
/// stops, and only the cancellation of the awaited task alone is an error.</summary>
internal static class SourceTaskOutcome
{
    internal static Task<T> Of<T>(Task<T> task) => task.IsCompletedSuccessfully ? task : WaitAsync(task);

    private static async Task<T> WaitAsync<T>(Task<T> task)
    {
        CancellationToken own = SourceHttpEnvironment.CurrentSourceCancellation();
        try { return await task.WaitAsync(own); }
        catch (OperationCanceledException)
        {
            if (task.IsCompleted && !task.IsCanceled) return GuestAwaitResults.ReadCompleted(task);
            own.ThrowIfCancellationRequested();
            throw Cancelled();
        }
    }

    internal static Exception Cancelled() => GuestResults.Throw(new GuestError("TaskCancelled", "the task was cancelled"));
}

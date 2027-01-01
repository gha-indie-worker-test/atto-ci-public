using System.Text;

namespace Ores.Net.Runtime.Http;

/// <summary>`thread.create(f, x) with { … }` of atto-spec chapter 30: says what a
/// thread will do, and starts nothing.</summary>
public sealed class SourceThread<T>(Func<T> work, string? name, long? stackSize)
{
    public SourceThreadHandle<T> Run()
    {
        if (name is not null && (name.Contains('\0') || Encoding.UTF8.GetByteCount(name) is < 1 or > 15))
            throw SourceThreads.Refused("a thread's name has 1 to 15 bytes");
        if (stackSize is < 256 * 1024 or > 1024 * 1024 * 1024)
            throw SourceThreads.Refused("a thread's stack has 256 KiB to 1 GiB");
        var result = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        SourceHttpEnvironment.Threads.Start(() =>
        {
            try
            {
                T value = work();
                return () => result.SetResult(value);
            }
            catch (Exception failure)
            {
                // Its own failure stays on the thread. Whoever joins learns which kind it was.
                string how = failure is GuestRaiseSignal ? "raised" : GuestResults.IsOrdinary(failure) ? "threw" : "panicked";
                return () => result.SetException(SourceThreads.Refused("the thread's function " + how));
            }
        }, name ?? "thread", (int)(stackSize ?? 0));
        return new SourceThreadHandle<T>(result.Task);
    }
}

public static class SourceThread
{
    public static SourceThread<T> Create<TArgument, T>(Func<TArgument, T> entry, TArgument argument, string? name = null, long? stackSize = null) =>
        new(() => entry(argument), name, stackSize);

    public static SourceThread<bool> CreateVoid<TArgument>(Action<TArgument> entry, TArgument argument, string? name = null, long? stackSize = null) =>
        new(() => { entry(argument); return true; }, name, stackSize);
}

public sealed class SourceThreadHandle<T>
{
    private readonly Task<T> _result;
    internal SourceThreadHandle(Task<T> result) => _result = result;

    /// <summary>Waits without a carrier. Cancelling the wait does not stop the thread.</summary>
    public SourceTaskReady<T> Join() => SourceTaskReady<T>.FromTask(SourceTaskOutcome.Of(_result));
}

/// <summary>The threads that one program started and that have not ended.</summary>
internal sealed class SourceThreads(int limit)
{
    internal const int MaximumLimit = 1024;
    private readonly object _gate = new();
    private readonly List<Thread> _running = [], _finished = [];
    private TaskCompletionSource? _idle;

    internal static Exception Refused(string why) => GuestResults.Throw(new GuestError("ThreadError", why));

    // <paramref name="work"/> gives what tells its result, which happens when
    // there is room for another thread.
    internal void Start(Func<Action> work, string name, int stackSize)
    {
        Thread[] ending;
        lock (_gate) { ending = [.. _finished]; _finished.Clear(); }
        // These hold no lock and run no code of the program any more.
        foreach (Thread ended in ending) ended.Join();
        Thread? thread = null;
        thread = new Thread(() =>
        {
            Action tell = work();
            lock (_gate)
            {
                _running.Remove(thread!);
                _finished.Add(thread!);
                if (_running.Count == 0) _idle?.TrySetResult();
            }
            tell();
        }, stackSize)
        { IsBackground = true, Name = name };
        lock (_gate)
        {
            if (_running.Count >= limit)
                throw Refused($"thread limit reached: the program may run {limit} at once, see ATTO_THREADS");
            _running.Add(thread);
        }
        // It gets nothing of the code that starts it, such as its actor.
        try { thread.UnsafeStart(); }
        catch (Exception failure) when (failure is ThreadStartException or OutOfMemoryException)
        {
            lock (_gate) _running.Remove(thread);
            throw Refused("start a thread: " + failure.Message);
        }
    }

    internal Task WhenIdle()
    {
        lock (_gate)
            return _running.Count == 0 ? Task.CompletedTask
                : (_idle ??= new(TaskCreationOptions.RunContinuationsAsynchronously)).Task;
    }
}

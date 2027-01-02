using System.Runtime.CompilerServices;

namespace Ores.Net.Runtime.Http;

internal static class BoundedWaits
{
    /// <summary>Waits for <paramref name="task"/> or the cancellation, like
    /// <see cref="Task.WaitAsync(CancellationToken)"/>. That one resumes through the
    /// thread pool, which costs two thread switches for each wait. This one goes
    /// straight back to the scheduler of the waiter.</summary>
    internal static BoundedWait Until(this Task task, CancellationToken cancellation) => new(task, cancellation);

    internal static async Task AsTask(this BoundedWait wait) => await wait;
}

/// <summary>One wait. Await it once, or start it once.</summary>
internal sealed class BoundedWait(Task task, CancellationToken cancellation) : ICriticalNotifyCompletion
{
    private Action? _resume;
    private TaskScheduler? _scheduler;
    private CancellationTokenRegistration _registration;
    private bool _finished;

    public BoundedWait GetAwaiter() => this;
    public bool IsCompleted => task.IsCompleted || cancellation.IsCancellationRequested;
    public void OnCompleted(Action continuation) => UnsafeOnCompleted(continuation);

    public void UnsafeOnCompleted(Action continuation)
    {
        Register(TaskScheduler.Current, continuation);
        task.GetAwaiter().UnsafeOnCompleted(Finish);
    }

    /// <summary>Runs <paramref name="resume"/> on <paramref name="scheduler"/> after either.</summary>
    internal void Start(TaskScheduler scheduler, Action resume)
    {
        Register(scheduler, resume);
        task.ContinueWith(static (_, wait) => ((BoundedWait)wait!).Finish(), this, CancellationToken.None,
            TaskContinuationOptions.DenyChildAttach, scheduler);
    }

    // Before the task gets its continuation, which therefore sees the whole registration.
    private void Register(TaskScheduler scheduler, Action resume)
    {
        _scheduler = scheduler;
        _resume = resume;
        _registration = cancellation.UnsafeRegister(static wait => ((BoundedWait)wait!).Cancel(), this);
    }

    private void Finish()
    {
        if (Interlocked.Exchange(ref _resume, null) is not { } resume) return;
        _finished = true;
        _registration.Unregister();
        resume();
    }

    private void Cancel()
    {
        if (Interlocked.Exchange(ref _resume, null) is { } resume)
            Task.Factory.StartNew(resume, CancellationToken.None, TaskCreationOptions.DenyChildAttach, _scheduler!);
    }

    public void GetResult()
    {
        if (_finished || task.IsCompleted) GuestAwaitResults.ObserveCompleted(task);
        else throw new OperationCanceledException(cancellation);
    }
}

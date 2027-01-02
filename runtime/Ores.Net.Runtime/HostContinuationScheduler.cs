namespace Ores.Net.Runtime;

/// <summary>
/// Trusted async transport bookkeeping uses the same shared actor carrier
/// pool as guest turns. Its reservation is independent of ordinary actor
/// admission: an accepted I/O operation must be able to publish retirement
/// even when actor mailboxes fill the guest queue. No new worker is created
/// for this scheduler and no continuation is invoked inline by the reactor.
/// </summary>
public sealed class HostContinuationScheduler : TaskScheduler, IDisposable
{
    private readonly object _gate = new();
    private readonly int _reservation;
    private readonly Func<Action, bool> _submit;
    private readonly Action _release;
    internal SharedReactorPool.IReactor? Reactor { get; }
    private int _pending, _running;
    private TaskCompletionSource? _idle;
    private bool _disposed;

    internal HostContinuationScheduler(int reservation, Func<Action, bool> submit, Action release,
        SharedReactorPool.IReactor? reactor)
    {
        _reservation = reservation;
        _submit = submit;
        _release = release;
        Reactor = reactor;
    }

    public Task Run(Func<Task> operation) =>
        Task.Factory.StartNew(operation, CancellationToken.None, TaskCreationOptions.DenyChildAttach, this).Unwrap();

    // An await continuation that QueueTask rejects is lost without an error,
    // so work above the reservation waits here in FIFO order. It is non-empty
    // only while every reserved place is in use.
    private readonly Queue<Task> _overflow = new();

    protected override void QueueTask(Task task)
    {
        lock (_gate)
        {
            if (_disposed) throw new ObjectDisposedException(nameof(HostContinuationScheduler));
            if (_pending >= _reservation)
            {
                _overflow.Enqueue(task);
                return;
            }
            ++_pending;
            if (_submit(() => Execute(task))) return;
            --_pending;
            throw new InvalidOperationException("Host continuation scheduler closed");
        }
    }

    private void Execute(Task task)
    {
        Task? orphan = null;
        lock (_gate)
        {
            Interlocked.Increment(ref _running);
            // Hand this reserved place to the oldest waiting continuation.
            if (!_overflow.TryDequeue(out Task? next)) --_pending;
            else if (!_submit(() => Execute(next))) orphan = next;
        }
        TryExecuteTask(task);
        // The carrier pool closed: finish accepted work on this carrier.
        if (orphan is not null) Execute(orphan);
        if (Interlocked.Decrement(ref _running) == 0 && Volatile.Read(ref _idle) is not null) SignalIdle();
    }

    /// <summary>Completes when no continuation waits or runs here. The last one
    /// of a cancelled task can still be queued when its owner has ended.</summary>
    public Task WhenIdle()
    {
        Task idle;
        lock (_gate) idle = (_idle ??= new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously)).Task;
        // One of the two sees the other: this the last end, or that end this wait.
        Interlocked.MemoryBarrier();
        SignalIdle();
        return idle;
    }

    private void SignalIdle()
    {
        lock (_gate)
        {
            if (_pending != 0 || Volatile.Read(ref _running) != 0) return;
            _idle?.TrySetResult();
            _idle = null;
        }
    }

    protected override bool TryExecuteTaskInline(Task task, bool taskWasPreviouslyQueued) => false;

    protected override IEnumerable<Task>? GetScheduledTasks() => null;

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            if (_pending != 0)
                throw new InvalidOperationException("Drain host continuations before disposal");
            _disposed = true;
            _release();
        }
    }
}

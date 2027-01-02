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
    private int _pending;
    private volatile bool _disposed;
    private int _overflowing; // how many wait
    private int _accepted; // how many wait or run, each until its chain of awaits ended
    private TaskCompletionSource? _idle;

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

    // What the running continuation queues itself. Its carrier runs that next,
    // so that one chain of awaits needs no lock, no wake and no second carrier.
    private const int LocalBudget = 32;
    [ThreadStatic] private static HostContinuationScheduler? t_running;
    [ThreadStatic] private static Queue<Task>? t_local;

    protected override void QueueTask(Task task)
    {
        if (ReferenceEquals(t_running, this)) (t_local ??= new()).Enqueue(task);
        else Submit(task);
    }

    private void Submit(Task task)
    {
        if (!_disposed)
        {
            Interlocked.Increment(ref _accepted);
            if (Interlocked.Increment(ref _pending) <= _reservation)
            {
                if (_submit(() => Execute(task))) return;
                Interlocked.Decrement(ref _pending);
                End();
                throw new InvalidOperationException("Host continuation scheduler closed");
            }
            lock (_gate)
            {
                _overflow.Enqueue(task);
                Volatile.Write(ref _overflowing, _overflow.Count);
            }
            // A place may have become free before the line above.
            Interlocked.Decrement(ref _pending);
            FillPlaces();
            return;
        }
        throw new ObjectDisposedException(nameof(HostContinuationScheduler));
    }

    private void Execute(Task task)
    {
        // The place is free before the work runs, which may dispose this.
        Interlocked.Decrement(ref _pending);
        FillPlaces();
        RunChain(task);
        End();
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

    private void End()
    {
        if (Interlocked.Decrement(ref _accepted) == 0 && Volatile.Read(ref _idle) is not null) SignalIdle();
    }

    private void SignalIdle()
    {
        lock (_gate)
        {
            if (Volatile.Read(ref _accepted) != 0) return;
            _idle?.TrySetResult();
            _idle = null;
        }
    }

    // Hands free places to the oldest waiting continuations.
    private void FillPlaces()
    {
        while (Volatile.Read(ref _overflowing) != 0)
        {
            Task next;
            lock (_gate)
            {
                if (_overflow.Count == 0) return;
                if (Interlocked.Increment(ref _pending) > _reservation)
                {
                    Interlocked.Decrement(ref _pending);
                    return;
                }
                next = _overflow.Dequeue();
                Volatile.Write(ref _overflowing, _overflow.Count);
            }
            if (_submit(() => Execute(next))) continue;
            // The carrier pool closed: finish accepted work on this carrier.
            Execute(next);
        }
    }

    private void RunChain(Task task)
    {
        HostContinuationScheduler? outer = t_running;
        t_running = this;
        try
        {
            TryExecuteTask(task);
            for (int ran = 1; t_local is { Count: not 0 } local; ++ran)
            {
                Task next = local.Dequeue();
                if (ran < LocalBudget || !TrySubmit(next)) TryExecuteTask(next);
            }
        }
        finally { t_running = outer; }
    }

    // A long chain goes back to the pool, so that it cannot keep sockets and
    // actors from their turn. Work accepted here still runs after a disposal.
    private bool TrySubmit(Task task)
    {
        try { Submit(task); return true; }
        catch (InvalidOperationException) { return false; }
    }

    protected override bool TryExecuteTaskInline(Task task, bool taskWasPreviouslyQueued) => false;

    protected override IEnumerable<Task>? GetScheduledTasks() => null;

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            Interlocked.MemoryBarrier();
            if (Volatile.Read(ref _pending) != 0 || _overflow.Count != 0)
            {
                _disposed = false;
                throw new InvalidOperationException("Drain host continuations before disposal");
            }
            _release();
        }
    }
}

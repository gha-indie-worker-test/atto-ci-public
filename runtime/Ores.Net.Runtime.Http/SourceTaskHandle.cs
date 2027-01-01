namespace Ores.Net.Runtime.Http;

internal interface ISourceChildTask
{
    void Cancel();
    Task RetireAsync();
    bool TryRetireJoined();
}

/// <summary>Lexical structured child scope. Returning from the owning source
/// callable cancels unfinished descendants and awaits their physical retirement.</summary>
public sealed class SourceTaskScope : IAsyncDisposable
{
    private readonly object _gate = new();
    private readonly List<ISourceChildTask> _children = [];
    private readonly SourceTaskScope? _parent;
    private bool _closed;
    internal SourceTaskScope()
    {
        _parent = SourceHttpEnvironment.TaskScope.Value;
        SourceHttpEnvironment.TaskScope.Value = this;
    }

    internal T Admit<T>(Func<T> create) where T : ISourceChildTask
    {
        lock (_gate)
        {
            _children.RemoveAll(child => child.TryRetireJoined());
            if (_closed || _children.Count >= SourceHttpEnvironment.MaximumSourceTasks) throw new InvalidOperationException("Structured task scope admission closed or exhausted");
            T task = create();
            _children.Add(task);
            return task;
        }
    }

    public ValueTask DisposeAsync()
    {
        ISourceChildTask[] children;
        lock (_gate)
        {
            if (_closed) return ValueTask.CompletedTask;
            _closed = true;
            children = _children.ToArray();
            _children.Clear();
        }
        if (ReferenceEquals(SourceHttpEnvironment.TaskScope.Value, this)) SourceHttpEnvironment.TaskScope.Value = _parent;
        return new ValueTask(RetireAsync(children));
    }

    private static async Task RetireAsync(ISourceChildTask[] children)
    {
        foreach (ISourceChildTask child in children) child.Cancel();
        await Task.WhenAll(children.Select(child => child.RetireAsync()));
    }
}

/// <summary>Owned task control plus its single terminal result receipt.
/// Child continuations are admitted to the root carrier scheduler.</summary>
public sealed class SourceTaskHandle<T> : ISourceChildTask
{
    private readonly CancellationTokenSource _cancellation;
    private readonly Task<T> _task;
    private int _joined, _disposed;
    private readonly bool _discarded;

    internal SourceTaskHandle(HostContinuationScheduler scheduler, Func<Task<T>> operation, CancellationToken parent, long identity, Func<long, Task>? retire = null, bool discard = false)
    {
        _cancellation = CancellationTokenSource.CreateLinkedTokenSource(parent);
        _discarded = discard;
        try
        {
            _task = Task.Factory.StartNew(async () =>
            {
                CancellationToken token = _cancellation.Token;
                CancellationToken prior = SourceHttpEnvironment.TaskCancellation.Value;
                long priorIdentity = SourceHttpEnvironment.TaskIdentity.Value;
                SourceHttpEnvironment.TaskCancellation.Value = token;
                SourceHttpEnvironment.TaskIdentity.Value = identity;
                try
                {
                    token.ThrowIfCancellationRequested();
                    T value = await operation();
                    token.ThrowIfCancellationRequested();
                    return value;
                }
                finally
                {
                    try { if (retire is not null) await retire(identity); }
                    finally
                    {
                        SourceHttpEnvironment.TaskCancellation.Value = prior;
                        SourceHttpEnvironment.TaskIdentity.Value = priorIdentity;
                    }
                }
            }, CancellationToken.None, TaskCreationOptions.DenyChildAttach, scheduler).Unwrap();
        }
        catch { _cancellation.Dispose(); throw; }
    }

    public Task<T> JoinAsync()
    {
        if (Interlocked.Exchange(ref _joined, 1) != 0) throw new InvalidOperationException("Task result already consumed");
        return _task;
    }

    public SourceTaskReady<T> GetReady() => new(JoinAsync());

    public void Cancel()
    {
        try
        {
            if (Volatile.Read(ref _disposed) == 0 && !_task.IsCompleted) _cancellation.Cancel();
        }
        catch (ObjectDisposedException) { }
    }

    bool ISourceChildTask.TryRetireJoined()
    {
        if (!_task.IsCompleted || Volatile.Read(ref _joined) == 0 && !(_discarded && _task.IsCompletedSuccessfully)) return false;
        ReleaseCancellation();
        return true;
    }

    private void ReleaseCancellation()
    {
        if (Interlocked.Exchange(ref _disposed, 1) == 0) _cancellation.Dispose();
    }

    async Task ISourceChildTask.RetireAsync()
    {
        try { await _task; }
        catch (OperationCanceledException) when (_cancellation.IsCancellationRequested) { }
        catch (Exception) when (Volatile.Read(ref _joined) != 0) { }
        finally { ReleaseCancellation(); }
    }
}

/// <summary>Single result projection whose readiness may be selected without
/// consuming it on a losing arm.</summary>
public sealed class SourceTaskReady<T>
{
    private readonly Task<T> _task;
    private int _taken;
    internal SourceTaskReady(Task<T> task) => _task = task;
    public static SourceTaskReady<T> FromTask(Task<T> task) => new(task);

    public Task<T> TakeAsync()
    {
        if (Interlocked.Exchange(ref _taken, 1) != 0) throw new InvalidOperationException("Task result receipt already consumed");
        return _task;
    }

    internal async Task<ISourceSelectionReservation> ReserveAsync(CancellationToken cancellation)
    {
        T value = await _task.WaitAsync(cancellation);
        return new SourceSelectionReservation(() =>
        {
            cancellation.ThrowIfCancellationRequested();
            if (Interlocked.Exchange(ref _taken, 1) != 0) throw new InvalidOperationException("Task result receipt already consumed");
            return value!;
        }, () => { });
    }
}

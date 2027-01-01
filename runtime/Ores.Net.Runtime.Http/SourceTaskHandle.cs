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
    // The result is handed out once. Until someone has looked at it, a failure
    // belongs to the scope.
    private int _joined, _observed, _disposed;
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
        ClaimResult();
        Volatile.Write(ref _observed, 1);
        return _task;
    }

    private void ClaimResult()
    {
        if (Interlocked.Exchange(ref _joined, 1) != 0) throw new InvalidOperationException("Task result already consumed");
    }

    public SourceTaskReady<T> GetReady()
    {
        ClaimResult();
        return new(_task, Cancel, () => Volatile.Write(ref _observed, 1));
    }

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
        if (!_task.IsCompleted || Volatile.Read(ref _observed) == 0 && !(_discarded && _task.IsCompletedSuccessfully)) return false;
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
        catch (Exception) when (Volatile.Read(ref _observed) != 0) { }
        finally { ReleaseCancellation(); }
    }
}

/// <summary>A read or write that started without waiting. A failure that nobody
/// reads is dropped with its receipt: it is not a failed task.</summary>
internal sealed class SourcePendingOperation<T> : ISourceChildTask
{
    private readonly CancellationTokenSource _cancellation;
    private readonly Task<T> _task;
    private int _disposed;
    internal SourceTaskReady<T> Receipt { get; }

    internal SourcePendingOperation(Func<CancellationToken, Task<T>> operation, CancellationToken parent)
    {
        _cancellation = CancellationTokenSource.CreateLinkedTokenSource(parent);
        _task = operation(_cancellation.Token);
        Receipt = new SourceTaskReady<T>(_task, Cancel);
    }

    public void Cancel()
    {
        try { if (!_task.IsCompleted) _cancellation.Cancel(); }
        catch (ObjectDisposedException) { }
    }

    public bool TryRetireJoined()
    {
        if (!_task.IsCompleted) return false;
        _ = _task.Exception;
        if (Interlocked.Exchange(ref _disposed, 1) == 0) _cancellation.Dispose();
        return true;
    }

    public async Task RetireAsync()
    {
        try { await _task; }
        catch (Exception) { /* Whoever holds the receipt sees it. */ }
        TryRetireJoined();
    }
}

/// <summary>Single result projection whose readiness may be selected without
/// consuming it on a losing arm.</summary>
public sealed class SourceTaskReady<T>
{
    private readonly Task<T> _task;
    private readonly Action? _cancel, _observe;
    private int _taken;
    internal SourceTaskReady(Task<T> task, Action? cancel = null, Action? observe = null)
    {
        _task = task;
        _cancel = cancel;
        _observe = observe;
    }
    public static SourceTaskReady<T> FromTask(Task<T> task) => new(task);

    public Task<T> TakeAsync()
    {
        if (Interlocked.Exchange(ref _taken, 1) != 0) throw new InvalidOperationException("Task result receipt already consumed");
        _observe?.Invoke();
        return _task;
    }

    /// <summary>Asks the task or the pending operation to stop. Another Future
    /// cannot be cancelled.</summary>
    public void Cancel()
    {
        if (_cancel is null)
            throw GuestResults.Throw(new GuestError("TaskCancelTargetError", "E_TASK_CANCEL_TARGET: this Future does not come from a task"));
        _cancel();
    }

    internal async Task<ISourceSelectionReservation> ReserveAsync(CancellationToken cancellation)
    {
        T value;
        try { value = await _task.WaitAsync(cancellation); }
        catch when (_task.IsFaulted) { _observe?.Invoke(); throw; }
        return new SourceSelectionReservation(() =>
        {
            cancellation.ThrowIfCancellationRequested();
            if (Interlocked.Exchange(ref _taken, 1) != 0) throw new InvalidOperationException("Task result receipt already consumed");
            _observe?.Invoke();
            return value!;
        }, () => { });
    }
}

/// <summary>A `Future&lt;void&gt;`. Runtime operations return a Task, which becomes one.</summary>
public sealed class SourceVoidReady
{
    private readonly Task? _task;
    private readonly SourceTaskReady<bool>? _ready;
    public SourceVoidReady(Task task) => _task = task;
    public SourceVoidReady(SourceTaskReady<bool> ready) => _ready = ready;
    public static implicit operator SourceVoidReady(Task task) => new(task);
    public static implicit operator Task(SourceVoidReady ready) => ready.TakeAsync();
    public System.Runtime.CompilerServices.TaskAwaiter GetAwaiter() => TakeAsync().GetAwaiter();
    public Task TakeAsync() => _task ?? _ready!.TakeAsync();
    public void Cancel()
    {
        (_ready ?? SourceTaskReady<bool>.FromTask(Task.FromResult(true))).Cancel();
    }
}


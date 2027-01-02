namespace Ores.Net.Runtime.Http;

internal interface ISourceChildTask
{
    void Cancel();
    Task RetireAsync();
    bool TryRetireJoined();

    /// <summary>Completes without an error when nothing of the child runs any more.</summary>
    Task Settled { get; }

    /// <summary>Tells <paramref name="scope"/> if the child fails. False for a
    /// read or write, which nobody has to wait for.</summary>
    bool ReportTo(SourceTaskScope scope);
}

/// <summary>Holds the tasks that a function, a task or a `task scope` started.
/// At the end of a function or task, unfinished ones are cancelled. A `task scope`
/// waits for them, and a failed one stops the others and the code in the scope.</summary>
public sealed class SourceTaskScope : IAsyncDisposable
{
    private readonly object _gate = new();
    private readonly List<ISourceChildTask> _children = [];
    private readonly SourceTaskScope? _parent;
    // Only a `task scope` has one.
    private readonly CancellationTokenSource? _stop;
    private readonly CancellationToken _prior;
    private readonly SourceHttpEnvironment? _main;
    private Exception? _failure, _thrown;
    private bool _closed;

    internal SourceTaskScope(CancellationToken? stoppedBy = null, SourceHttpEnvironment? main = null)
    {
        _parent = SourceHttpEnvironment.TaskScope.Value;
        // Code may call main too, which ends nothing.
        if (_parent is null) _main = main;
        SourceHttpEnvironment.TaskScope.Value = this;
        if (stoppedBy is not { } outer) return;
        _prior = SourceHttpEnvironment.TaskCancellation.Value;
        _stop = CancellationTokenSource.CreateLinkedTokenSource(outer);
        SourceHttpEnvironment.TaskCancellation.Value = _stop.Token;
    }

    internal T Admit<T>(Func<T> create) where T : ISourceChildTask
    {
        lock (_gate)
        {
            _children.RemoveAll(child => child.TryRetireJoined() || _stop is not null && child.Settled.IsCompleted);
            if (_closed || _children.Count >= SourceHttpEnvironment.MaximumSourceTasks) throw new InvalidOperationException("Structured task scope admission closed or exhausted");
            T task = create();
            _children.Add(task);
            if (_stop is not null) task.ReportTo(this);
            return task;
        }
    }

    internal void Fail(Exception failure)
    {
        Interlocked.CompareExchange(ref _failure, failure, null);
        try { _stop!.Cancel(); }
        catch (ObjectDisposedException) { }
    }

    /// <summary>Sees what leaves the body, and always lets it pass.</summary>
    public bool Note(Exception failure)
    {
        _thrown = failure;
        _ = SourceMailActorRef.NotePanic(failure);
        return false;
    }

    private bool Abandoned => _thrown is not null && SourceMailActorRef.Panicked;

    private ISourceChildTask[] End()
    {
        lock (_gate)
        {
            _closed = true;
            ISourceChildTask[] children = _children.ToArray();
            _children.Clear();
            return children;
        }
    }

    public ValueTask DisposeAsync()
    {
        if (_closed) return ValueTask.CompletedTask;
        ISourceChildTask[] children = End();
        if (ReferenceEquals(SourceHttpEnvironment.TaskScope.Value, this)) SourceHttpEnvironment.TaskScope.Value = _parent;
        if (_thrown is not (null or OperationCanceledException)) _main?.FailMain();
        foreach (ISourceChildTask child in children) child.Cancel();
        return Abandoned || children.Length == 0 ? ValueTask.CompletedTask : new ValueTask(RetireAsync(children));
    }

    private async Task RetireAsync(ISourceChildTask[] children)
    {
        try { await Task.WhenAll(children.Select(child => child.RetireAsync())); }
        // What the body threw came first.
        catch (Exception) when (_thrown is GuestSignal) { }
    }

    /// <summary>Ends a `task scope`. The code after it runs as before it, so
    /// that part may not be async.</summary>
    public Task CloseAsync()
    {
        ISourceChildTask[] children = End();
        SourceHttpEnvironment.TaskScope.Value = _parent;
        SourceHttpEnvironment.TaskCancellation.Value = _prior;
        if (_thrown is not null) _stop!.Cancel();
        return Abandoned ? Task.CompletedTask : SettleAsync(children);
    }

    private async Task SettleAsync(ISourceChildTask[] children)
    {
        foreach (ISourceChildTask child in children)
            if (!child.ReportTo(this)) child.Cancel();
        foreach (ISourceChildTask child in children) await child.Settled;
        bool stopped = _stop!.IsCancellationRequested;
        foreach (ISourceChildTask child in children) child.TryRetireJoined();
        _stop.Dispose();
        if (_thrown is not (null or OperationCanceledException)) return;
        if (_failure is { } failure) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Throw(failure);
        if (stopped && _thrown is null) throw new OperationCanceledException("the code around a task scope was cancelled");
    }
}

/// <summary>Owned task control plus its single terminal result receipt.
/// Child continuations are admitted to the root carrier scheduler, or to the
/// actor whose code started the task.</summary>
public sealed class SourceTaskHandle<T> : ISourceChildTask
{
    private readonly CancellationTokenSource _cancellation;
    private readonly Task<T> _task;
    private SourceTaskScope? _scope;
    // The result is handed out once. Until someone has looked at it, a failure
    // belongs to the scope.
    private int _joined, _observed, _disposed;
    private readonly bool _discarded;
    public Task Settled { get; }

    internal SourceTaskHandle(TaskScheduler scheduler, Func<Task<T>> operation, CancellationToken parent, long identity, Func<long, Task>? retire = null, bool discard = false)
    {
        _cancellation = CancellationTokenSource.CreateLinkedTokenSource(parent);
        _discarded = discard;
        SourceMailActorRef? actor = SourceMailActorRef.Running;
        try
        {
            actor?.AddTask();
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
                catch (Exception failure) when (SourceMailActorRef.NotePanic(failure)) { throw; }
                finally
                {
                    actor?.RemoveTask();
                    try { if (retire is not null) await retire(identity); }
                    finally
                    {
                        SourceHttpEnvironment.TaskCancellation.Value = prior;
                        SourceHttpEnvironment.TaskIdentity.Value = priorIdentity;
                    }
                }
            }, CancellationToken.None, TaskCreationOptions.DenyChildAttach, scheduler).Unwrap();
            Settled = _task.ContinueWith(Settle, CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
        }
        catch { _cancellation.Dispose(); throw; }
    }

    // Before anyone who waits for the task goes on.
    private void Settle(Task<T> task)
    {
        if (task.IsFaulted) Volatile.Read(ref _scope)?.Fail(task.Exception!.InnerException!);
    }

    bool ISourceChildTask.ReportTo(SourceTaskScope scope)
    {
        // Either this sees the failure or Settle sees the scope.
        Interlocked.Exchange(ref _scope, scope);
        if (_task.IsFaulted) Settle(_task);
        return true;
    }

    public Task<T> JoinAsync()
    {
        ClaimResult();
        Volatile.Write(ref _observed, 1);
        return SourceTaskOutcome.Of(_task);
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
    public Task Settled { get; }
    public bool ReportTo(SourceTaskScope scope) => false;

    internal SourcePendingOperation(Func<CancellationToken, Task<T>> operation, CancellationToken parent)
    {
        _cancellation = CancellationTokenSource.CreateLinkedTokenSource(parent);
        _task = operation(_cancellation.Token);
        Settled = _task.ContinueWith(static done => { _ = done.Exception; }, CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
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
    private readonly Task<T>? _given;
    private readonly Lazy<Task<T>>? _later;
    private readonly Action? _cancel, _observe;
    private int _taken;
    private Task<T> _task => _given ?? _later!.Value;
    private SourceTaskReady(Lazy<Task<T>> later) => _later = later;
    internal SourceTaskReady(Task<T> task, Action? cancel = null, Action? observe = null)
    {
        _given = task;
        _cancel = cancel;
        _observe = observe;
    }
    public static SourceTaskReady<T> FromTask(Task<T> task) => new(task);

    /// <summary>Starts the work when somebody waits for it.</summary>
    public static SourceTaskReady<T> WhenTaken<TGiven>(TGiven given, Func<TGiven, Task<T>> start) =>
        new(new Lazy<Task<T>>(() => start(given)));

    public Task<T> TakeAsync()
    {
        if (Interlocked.Exchange(ref _taken, 1) != 0) throw new InvalidOperationException("Task result receipt already consumed");
        _observe?.Invoke();
        return _cancel is null ? _task : SourceTaskOutcome.Of(_task);
    }

    /// <summary>The task itself. A value that cannot be copied has one reader, so
    /// watching it takes the result.</summary>
    internal Task<T> Watch(bool copies)
    {
        if (!copies && Interlocked.Exchange(ref _taken, 1) != 0) throw new InvalidOperationException("Task result receipt already consumed");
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
        catch (OperationCanceledException) when (_task.IsCanceled && !cancellation.IsCancellationRequested)
        {
            _observe?.Invoke();
            throw SourceTaskOutcome.Cancelled();
        }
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
    internal Task Watch() => _task ?? _ready!.Watch(copies: true);
    public void Cancel()
    {
        (_ready ?? SourceTaskReady<bool>.FromTask(Task.FromResult(true))).Cancel();
    }
}


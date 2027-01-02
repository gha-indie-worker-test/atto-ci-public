using System.Collections.Concurrent;

namespace Ores.Net.Runtime.EventSourcing;

/// <summary>
/// Runs event-sourced actors on an <see cref="ActorRuntime"/>, so that no caller waits for the
/// disk. It is the .NET version of EventSourcedServiceV1.hpp in atto-source.llvm.
///
/// <para>The actors decide on the runtime's shared carriers. Everything that waits happens in
/// one isolated actor with its own carrier, one thing at a time.</para>
///
/// <para>Dispose the service before the runtime, and then the store. If the runtime ends first,
/// commands that were not finished get <c>OutcomeUnknown</c> or <c>Unavailable</c>.</para>
/// </summary>
public sealed class EventSourcedServiceV1 : IAsyncDisposable
{
    private readonly Lock _lock = new();
    private readonly HashSet<EventSourcedAsyncActorV1> _open = [];
    private readonly ActorRuntime _runtime;
    private readonly ActorRef _storage;
    private readonly ConcurrentQueue<(Action Do, TaskCompletionSource Done)> _work = new();
    private readonly Lock _joining = new();
    private readonly CancellationTokenSource _ends = new();
    private readonly Task _renewing;
    private int _waiting;
    private bool _closing;
    private readonly Lazy<Task> _closed;

    internal HostContinuationScheduler Carriers { get; }
    internal EventSourcedStoreV1 Store { get; }
    internal int Queue { get; }

    /// <param name="queue">How many commands can wait for one actor. Another one is refused with <c>Unavailable</c> and <c>FULL</c>.</param>
    public EventSourcedServiceV1(ActorRuntime runtime, EventSourcedStoreV1 store, int queue = 1024)
    {
        ArgumentNullException.ThrowIfNull(runtime);
        ArgumentNullException.ThrowIfNull(store);
        ArgumentOutOfRangeException.ThrowIfLessThan(queue, 1);
        (_runtime, Store, Queue) = (runtime, store, queue);
        _closed = new(CloseAsync);
        // More work than this waits in the scheduler.
        Carriers = runtime.CreateHostContinuationScheduler(reservation: 64);
        try { _storage = runtime.SpawnInOwnPool(ActorKind.Private, "atto-event-sourced", (_, _) => RunStorage()); }
        catch
        {
            Carriers.Dispose();
            throw;
        }
        _ = runtime.ObserveTermination(_storage).ContinueWith(_ => Stopped(), CancellationToken.None,
            TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
        // It returns at its first await, so this does not wait.
        _renewing = store.OnNodes ? RenewAsync() : Task.CompletedTask;
    }

    /// <summary>The native library knows when a lease needs it, and does nothing before.</summary>
    private async Task RenewAsync()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));
        try
        {
            while (await timer.WaitForNextTickAsync(_ends.Token).ConfigureAwait(false))
                await Work(Store.Renew).WaitAsync(_ends.Token).ConfigureAwait(false);
        }
        catch (Exception) { } // The service or its runtime has ended.
    }

    /// <summary>
    /// Takes an actor from its last owner and recovers its state. On several computers, this waits
    /// until the last owner has closed the actor or its lease is over.
    /// </summary>
    /// <exception cref="EventSourcedExceptionV1">It cannot start, for example because its data is damaged.</exception>
    public Task<EventSourcedAsyncActorV1<TState, TCommand>> OpenAsync<TState, TCommand>(EventSourcedProgramV1<TState, TCommand> program, string key) =>
        OpenAsync(new EventSourcedAsyncActorV1<TState, TCommand>(this, program, key));
    /// <inheritdoc cref="OpenAsync{TState, TCommand}"/>
    public Task<EventSourcedAsyncActorV1<TState, TCommand, TEffect>> OpenAsync<TState, TCommand, TEffect>(
        EventSourcedProgramV1<TState, TCommand, TEffect> program, string key) =>
        OpenAsync(new EventSourcedAsyncActorV1<TState, TCommand, TEffect>(this, program, key));

    private async Task<TActor> OpenAsync<TActor>(TActor actor) where TActor : EventSourcedAsyncActorV1
    {
        lock (_lock)
        {
            ObjectDisposedException.ThrowIf(_closing, this);
            _open.Add(actor);
        }
        var opened = await actor.OpenAsync().ConfigureAwait(false);
        while (opened is { Status: EventSourcedStatusV1.Unavailable, Detail: "HELD" })
        {
            await Task.Delay(100).ConfigureAwait(false);
            opened = await actor.OpenAsync().ConfigureAwait(false);
        }
        if (opened.Status == EventSourcedStatusV1.Committed) return actor;
        await actor.DisposeAsync().ConfigureAwait(false);
        throw new EventSourcedExceptionV1(opened.Detail);
    }

    internal void Forget(EventSourcedAsyncActorV1 actor)
    {
        lock (_lock) _open.Remove(actor);
    }

    /// <summary>
    /// Stores one command for each of several actors together. Either all of the actors change or
    /// none does, also after a crash. If one of them says no, none changes, and that answer is stored.
    /// Each actor finishes the commands that it got before, and takes no other one until the reply.
    ///
    /// <para>To retry, use the same operation ID with the same actors and commands, in any order.
    /// It is stored once. After <c>OutcomeUnknown</c>, open all of the actors again first.</para>
    /// </summary>
    /// <param name="operation">Names the transaction, with at most 128 printable ASCII characters.</param>
    /// <param name="commands">From <see cref="EventSourcedAsyncActorV1{TState, TCommand}.Command"/> of different actors of this service, at most 64.</param>
    public Task<EventSourcedTransactionReplyV1> CommitAsync(string operation, params IReadOnlyList<EventSourcedCommandV1> commands)
    {
        ArgumentNullException.ThrowIfNull(commands);
        var name = EventSourcedNativeV1.Name(operation);
        EventSourcedCommandV1[] all = [.. commands];
        if (all.Length is 0 or > 64) return Fault(null, "INVALID_TRANSACTION");
        var seen = new HashSet<EventSourcedAsyncActorV1>();
        for (var i = 0; i < all.Length; i++)
        {
            ArgumentNullException.ThrowIfNull(all[i], nameof(commands));
            if (all[i].Actor.Service != this) return Fault(i, "DIFFERENT_STORES");
            if (!seen.Add(all[i].Actor)) return Fault(i, "SAME_ACTOR_TWICE");
        }
        var transaction = new EventSourcedTransactionV1(this, name, all);
        // Two transactions have the same order in every queue, so they never wait for each other.
        lock (_joining) transaction.Join();
        return transaction.Answer;

        static Task<EventSourcedTransactionReplyV1> Fault(int? part, string code) =>
            Task.FromResult(new EventSourcedTransactionReplyV1(EventSourcedStatusV1.Fault, part, code, []));
    }

    /// <summary>Does something that waits for the disk, in the storage actor.</summary>
    internal Task Work(Action work)
    {
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _work.Enqueue((work, done));
        if (Interlocked.Increment(ref _waiting) == 1) _runtime.PostHostMessage(_storage);
        return done.Task;
    }

    private void RunStorage()
    {
        do
        {
            _work.TryDequeue(out var next);
            try
            {
                next.Do();
                next.Done.SetResult();
            }
            // The store was disposed too early. Its actors can still finish, but there is no renewal.
            catch (ObjectDisposedException error) { next.Done.SetException(error); }
        } while (Interlocked.Decrement(ref _waiting) != 0);
    }

    private void Stopped()
    {
        EventSourcedAsyncActorV1[] open;
        lock (_lock)
        {
            _closing = true;
            open = [.. _open];
            _open.Clear();
        }
        _ends.Cancel();
        foreach (var actor in open) actor.Stopped();
    }

    /// <summary>Finishes everything that was accepted, and closes all actors.</summary>
    public ValueTask DisposeAsync() => new(_closed.Value);

    private async Task CloseAsync()
    {
        EventSourcedAsyncActorV1[] open;
        lock (_lock)
        {
            _closing = true;
            open = [.. _open];
        }
        // Not under the lock: the runtime has locks of its own, and it calls Stopped.
        await Task.WhenAll(open.Select(actor => actor.DisposeAsync().AsTask())).ConfigureAwait(false);
        // Not before, because the last commands also need the lease.
        await _ends.CancelAsync().ConfigureAwait(false);
        await _renewing.ConfigureAwait(false);
        try { await _runtime.DrainAndStop(_storage).ConfigureAwait(false); }
        catch (InvalidOperationException) { return; } // The runtime has ended, and its carriers too.
        Carriers.Dispose();
    }
}

/// <summary>
/// The only owner of one event-sourced durable actor. No method blocks: a reply comes once the
/// data is on disk. The actor takes one command at a time, in the order of the calls.
///
/// <para>Commands, states and effects are bytes here. The actor's own C# types are in
/// <see cref="EventSourcedAsyncActorV1{TState, TCommand}"/>.</para>
/// </summary>
public class EventSourcedAsyncActorV1 : IAsyncDisposable
{
    /// <param name="All">The transaction that this actor waits for. It has its own start and answer.</param>
    private sealed record Request(Func<EventSourcedNativeV1.Actor, int> Start, Action<EventSourcedReplyV1> Answer, EventSourcedTransactionV1? All = null);
    private sealed record Now(long Version, long Replayed, long Epoch, byte[] State);

    private readonly Lock _lock = new();
    private readonly EventSourcedServiceV1 _service;
    private readonly EventSourcedNativeV1.Actor _actor;
    private readonly Action _work;
    private readonly ConcurrentQueue<EventSourcedEffectV1> _effects = new();
    // Guarded by _lock. The first request is the one that runs.
    private readonly Queue<Request> _requests = new();
    private string? _refuses;
    private Task? _closed;
    private bool _stopped;
    // Whether storage has got work for the first request, and whether it is getting some now.
    private bool _asked, _asking;
    private volatile Now _now = new(0, 0, 0, []);

    private protected EventSourcedAsyncActorV1(EventSourcedServiceV1 service, EventSourcedProgramV1 program, string key)
    {
        _service = service;
        _actor = EventSourcedNativeV1.Create(service.Store, program, key);
        _work = () => EventSourcedNativeV1.Work(_actor);
    }

    internal EventSourcedServiceV1 Service => _service;
    internal EventSourcedNativeV1.Actor Native => _actor;

    // These are from the last reply.
    public long Version => _now.Version;
    public byte[] EncodedState => [.. _now.State];
    /// <summary>How many stored events the start read.</summary>
    public long Replayed => _now.Replayed;
    /// <summary>Counts the owners of this actor.</summary>
    public long Epoch => _now.Epoch;

    /// <param name="operation">Names this command, with at most 128 printable ASCII characters.</param>
    /// <param name="command">The encoded command.</param>
    public Task<EventSourcedReplyV1> SubmitEncodedAsync(string operation, ReadOnlyMemory<byte> command) => SubmitAsync(operation, command.ToArray(), reply => reply);

    /// <summary>A command for <see cref="EventSourcedServiceV1.CommitAsync"/>. It does nothing else.</summary>
    /// <param name="command">The encoded command.</param>
    public EventSourcedCommandV1 EncodedCommand(ReadOnlyMemory<byte> command) => new(this, command.ToArray());

    private protected Task<T> SubmitAsync<T>(string operation, byte[] command, Func<EventSourcedReplyV1, T> answer)
    {
        var name = EventSourcedNativeV1.Name(operation);
        return Ask(actor => EventSourcedNativeV1.Submit(actor, name, command), answer);
    }

    /// <summary>
    /// The effects to send since the last call, oldest first. After a start, these are the ones
    /// that no receiver has confirmed. So a receiver can get an effect twice, with the same ID.
    /// A command's effects are here before its reply.
    /// </summary>
    public IReadOnlyList<EventSourcedEffectV1> TakeEncodedEffects()
    {
        var effects = new List<EventSourcedEffectV1>();
        while (_effects.TryDequeue(out var effect)) effects.Add(effect);
        return effects;
    }

    /// <summary>Says that the receiver has stored an effect. Repeat it unless the reply is <c>Committed</c>.</summary>
    public Task<EventSourcedReplyV1> ConfirmAsync(EventSourcedEffectV1 effect)
    {
        ArgumentNullException.ThrowIfNull(effect);
        var operation = EventSourcedNativeV1.Name(effect.Operation);
        return Ask(actor => EventSourcedNativeV1.Confirm(actor, operation, effect.Position), reply => reply);
    }

    /// <summary>
    /// Saves the state, so that the next start reads no events. The actor also does this by
    /// itself every 100 events.
    /// </summary>
    public Task SaveAsync() => Ask(EventSourcedNativeV1.Save, reply => reply);

    internal Task<EventSourcedReplyV1> OpenAsync() => Ask(EventSourcedNativeV1.Open, reply => reply);

    /// <summary>Finishes the commands that were accepted before, and lets the next owner start at once.</summary>
    public ValueTask DisposeAsync()
    {
        lock (_lock)
        {
            if (_closed is null)
            {
                _closed = Ask(EventSourcedNativeV1.Release, reply => reply, last: true);
                _refuses ??= "CLOSED";
            }
            return new(_closed);
        }
    }

    private Task<T> Ask<T>(Func<EventSourcedNativeV1.Actor, int> start, Func<EventSourcedReplyV1, T> answer, bool last = false)
    {
        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        var request = new Request(start, reply =>
        {
            try { done.TrySetResult(answer(reply)); }
            catch (Exception error) { done.TrySetException(error); }
        });
        if (Enqueue(request, last) is { } reason) request.Answer(Unavailable(reason));
        return done.Task;
    }

    /// <summary>Waits for the other actors of a transaction when its turn comes. Returns why not, if it is refused.</summary>
    internal string? Join(EventSourcedTransactionV1 all) => Enqueue(new(_ => 0, _ => all.Stop(), all));

    private string? Enqueue(Request request, bool last = false)
    {
        lock (_lock)
        {
            // The one that runs does not count.
            if ((_refuses ?? (_requests.Count > _service.Queue && !last ? "FULL" : null)) is { } reason) return reason;
            _requests.Enqueue(request);
            if (_requests.Count > 1) return null;
        }
        try
        {
            // The caller's context has nothing to do with the commands after this one.
            using (ExecutionContext.SuppressFlow()) _ = _service.Carriers.Run(RunAsync);
        }
        catch (TaskSchedulerException) { Stopped(); }
        return null;
    }

    private static EventSourcedReplyV1 Unavailable(string reason) => new(EventSourcedStatusV1.Unavailable, 0, false, null, reason);

    /// <summary>
    /// Runs on the carriers until no request is left, and each await continues there. It is
    /// started for the first request in an empty queue, so an actor has at most one.
    /// </summary>
    private async Task RunAsync()
    {
        Request? request;
        lock (_lock) _requests.TryPeek(out request);
        while (request is not null)
        {
            EventSourcedReplyV1? reply = null;
            try
            {
                if (request.All is { } all) await all.ArriveAsync();
                else
                {
                    for (var more = request.Start(_actor); more != 0; more = EventSourcedNativeV1.Next(_actor))
                    {
                        if (AskStorage() is not { } work) return; // Stopped has answered it.
                        await work;
                    }
                    reply = Finished();
                }
            }
            catch (Exception)
            {
                // The library refused a call. That is final for this owner.
                Stopped();
                return;
            }
            var closed = false;
            lock (_lock)
            {
                if (!_requests.TryDequeue(out _)) return; // Stopped has answered it.
                _asked = false;
                // Under the same lock, or the next call would start a second loop.
                if (!_requests.TryPeek(out var next) && _refuses is not null)
                {
                    closed = true;
                    _actor.Dispose();
                }
                if (reply is null) request.All!.Leave();
                else request.Answer(reply);
                request = next;
            }
            if (closed) _service.Forget(this);
        }
    }

    /// <summary>
    /// Null if the runtime has ended. While this asks, Stopped leaves the first request alone,
    /// because only this knows whether storage got the work.
    /// </summary>
    private Task? AskStorage()
    {
        lock (_lock)
        {
            if (_stopped) return null;
            _asking = true;
        }
        Task? work = null;
        try { work = _service.Work(_work); }
        catch (Exception) { } // The runtime has ended and takes no more work.
        lock (_lock)
        {
            _asking = false;
            if (work is not null) _asked = true;
            if (work is not null && !_stopped) return work;
        }
        Stopped();
        return null;
    }

    /// <summary>The reply of the library, once everything that came with it is here.</summary>
    internal EventSourcedReplyV1 Finished()
    {
        var reply = EventSourcedNativeV1.Reply(_actor);
        EventSourcedNativeV1.StateOf(_actor, out var now);
        if (now.Version != _now.Version || now.Epoch != _now.Epoch) _now = new(now.Version, now.Replayed, now.Epoch, now.State.ToArray());
        while (EventSourcedNativeV1.TakeEffect(_actor) is { } effect) _effects.Enqueue(effect);
        return reply;
    }

    /// <summary>The runtime has ended. The library may still use the actor, so the collector frees it.</summary>
    internal void Stopped()
    {
        lock (_lock)
        {
            _stopped = true;
            _refuses = "STOPPED";
            if (_asking)
            {
                // AskStorage answers the first one.
                var first = _requests.Dequeue();
                AnswerAll();
                _requests.Enqueue(first);
                return;
            }
            // Nobody knows whether a command that storage got is stored.
            if (_asked && _requests.TryDequeue(out var unknown))
                unknown.Answer(new(EventSourcedStatusV1.OutcomeUnknown, 0, false, null, "STOPPED"));
            AnswerAll();
        }

        void AnswerAll()
        {
            while (_requests.TryDequeue(out var request)) request.Answer(Unavailable("STOPPED"));
        }
    }
}

/// <summary>An <see cref="EventSourcedAsyncActorV1"/> with its own C# types.</summary>
public class EventSourcedAsyncActorV1<TState, TCommand> : EventSourcedAsyncActorV1
{
    private readonly EventSourcedProgramV1<TState, TCommand> _program;

    internal EventSourcedAsyncActorV1(EventSourcedServiceV1 service, EventSourcedProgramV1<TState, TCommand> program, string key)
        : base(service, program, key) => _program = program;

    /// <summary>The state after the last reply.</summary>
    public TState State => _program.State.Decode(EncodedState);

    /// <inheritdoc cref="EventSourcedAsyncActorV1.EncodedCommand"/>
    public EventSourcedCommandV1 Command(TCommand command) => new(this, _program.Command.Encode(command));

    /// <inheritdoc cref="EventSourcedAsyncActorV1.SubmitEncodedAsync"/>
    /// <param name="command">The command. Send an equal one to retry.</param>
    public Task<EventSourcedReplyV1<TState>> SubmitAsync(string operation, TCommand command) =>
        SubmitAsync(operation, _program.Command.Encode(command), reply => new EventSourcedReplyV1<TState>(reply, _program.State));
}

/// <summary>An <see cref="EventSourcedAsyncActorV1"/> with its own C# types, which sends effects.</summary>
public sealed class EventSourcedAsyncActorV1<TState, TCommand, TEffect> : EventSourcedAsyncActorV1<TState, TCommand>
{
    private readonly EventSourcedProgramV1<TState, TCommand, TEffect> _program;

    internal EventSourcedAsyncActorV1(EventSourcedServiceV1 service, EventSourcedProgramV1<TState, TCommand, TEffect> program, string key)
        : base(service, program, key) => _program = program;

    /// <inheritdoc cref="EventSourcedAsyncActorV1.TakeEncodedEffects"/>
    public IReadOnlyList<EventSourcedEffectV1<TEffect>> TakeEffects() =>
        [.. TakeEncodedEffects().Select(effect => new EventSourcedEffectV1<TEffect>(effect, _program.Effect))];
}

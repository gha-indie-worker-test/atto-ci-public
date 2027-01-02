namespace Ores.Net.Runtime.EventSourcing;

/// <summary>What one actor does in a transaction. <see cref="EventSourcedAsyncActorV1{TState, TCommand}.Command"/> makes it.</summary>
public sealed class EventSourcedCommandV1
{
    internal EventSourcedAsyncActorV1 Actor { get; }
    internal byte[] Encoded { get; }
    internal EventSourcedCommandV1(EventSourcedAsyncActorV1 actor, byte[] encoded) => (Actor, Encoded) = (actor, encoded);
}

/// <summary>The answer to one command for each of several actors.</summary>
/// <param name="Status"><c>Refused</c> if at least one actor said no. Then no actor has changed.</param>
/// <param name="Part">The first command whose actor said no or has the problem, counted from 0. Null if it is none of them.</param>
/// <param name="Detail">The reason of that actor, or a code for what went wrong.</param>
/// <param name="Replies">
/// One for each command, if the transaction is stored. In a refused one, all of them are <c>Refused</c>,
/// and the detail is empty for an actor that would have said yes.
/// </param>
public sealed record EventSourcedTransactionReplyV1(EventSourcedStatusV1 Status, int? Part, string Detail, IReadOnlyList<EventSourcedReplyV1> Replies);

/// <summary>
/// A transaction that waits or runs. It is a request in the queue of each of its actors. The
/// last actor that gets to it runs it, while the others wait.
/// </summary>
internal sealed class EventSourcedTransactionV1(EventSourcedServiceV1 service, byte[] operation, EventSourcedCommandV1[] commands)
{
    private readonly Lock _lock = new();
    private readonly TaskCompletionSource<EventSourcedTransactionReplyV1> _answer = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource _over = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private int _missing = commands.Length, _inside = commands.Length;
    // Guarded by _lock. Whether storage has got the work, and whether it is getting it now.
    private bool _stopped, _asked, _asking;
    private EventSourcedTransactionReplyV1? _reply;

    public Task<EventSourcedTransactionReplyV1> Answer => _answer.Task;

    /// <summary>If one actor takes nothing, the others go on without this.</summary>
    public void Join()
    {
        for (var i = 0; i < commands.Length; i++)
        {
            if (commands[i].Actor.Join(this) is not { } reason) continue;
            lock (_lock) _reply ??= Unavailable(i, reason);
            Stop();
            return;
        }
    }

    /// <summary>An actor has nothing else to do. This returns when it can go on.</summary>
    public async Task ArriveAsync()
    {
        if (Interlocked.Decrement(ref _missing) != 0)
        {
            await _over.Task;
            return;
        }
        try { await RunAsync(); }
        finally { _over.TrySetResult(); }
    }

    /// <summary>An actor can take other commands. The answer comes after the last one, so that its caller finds them all free.</summary>
    public void Leave()
    {
        if (Interlocked.Decrement(ref _inside) != 0) return;
        lock (_lock)
            if (_reply is not null) _answer.TrySetResult(_reply);
    }

    private async Task RunAsync()
    {
        lock (_lock)
            if (_stopped) return;
        // While storage uses it, a call there keeps it. So it can be disposed on every path.
        using var all = EventSourcedNativeV1.Transaction.Create([.. commands.Select(command => command.Actor.Native)]);
        for (var more = EventSourcedNativeV1.Commit(all, operation, [.. commands.Select(command => command.Encoded)]); more != 0; more = EventSourcedNativeV1.Next(all))
        {
            if (AskStorage(all) is not { } work) return;
            await work;
        }
        var (reply, stored) = EventSourcedNativeV1.Reply(all);
        if (stored) reply = reply with { Replies = [.. commands.Select(command => command.Actor.Finished())] };
        lock (_lock) _reply ??= reply;
    }

    /// <summary>
    /// Null if storage did not get the work, because the runtime has ended. While this asks, only
    /// this knows. Once storage has the work, nobody may use the actors before it is done.
    /// </summary>
    private Task? AskStorage(EventSourcedNativeV1.Transaction all)
    {
        lock (_lock)
        {
            if (_stopped) return null;
            _asking = true;
        }
        Task? work = null;
        try { work = service.Work(() => EventSourcedNativeV1.Work(all)); }
        catch (Exception) { } // The runtime has ended and takes no more work.
        lock (_lock)
        {
            _asking = false;
            _asked = work is not null;
            if (_asked && !_stopped) return work;
        }
        Stop();
        return work;
    }

    /// <summary>At least one of the actors takes part no more. Everybody gets an answer that is true.</summary>
    public void Stop()
    {
        lock (_lock)
        {
            _stopped = true;
            if (_asking) return; // AskStorage answers.
            _answer.TrySetResult(_reply ??= _asked
                ? new(EventSourcedStatusV1.OutcomeUnknown, null, "STOPPED", [])
                : Unavailable(null, "STOPPED"));
            if (_asked) return; // The other actors wait until storage is done.
        }
        _over.TrySetResult();
    }

    private static EventSourcedTransactionReplyV1 Unavailable(int? part, string reason) => new(EventSourcedStatusV1.Unavailable, part, reason, []);
}

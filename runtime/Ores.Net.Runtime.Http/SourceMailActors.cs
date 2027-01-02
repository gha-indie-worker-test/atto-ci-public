using System.Buffers;
using System.Buffers.Binary;
using System.Numerics;
using System.Runtime.InteropServices;
using System.Text;

namespace Ores.Net.Runtime.Http;

public sealed record SourceSendAck(long Sequence);
public sealed record SourceSendError(long Code, string Message);

/// <summary>State is null for a stateless actor.</summary>
public sealed record SourceMailActorBehavior(Func<SourceMail, Task> RunReceive, SourceActorState? State,
    Func<SourceLocalActorContext, Task>? TearDown = null);

public sealed class SourceActorFailureException(string message, Exception inner) : Exception(message, inner);

/// <summary>One admitted message. Its receive may suspend: every resumed
/// segment runs as a separate physical turn of the owning actor.</summary>
public sealed class SourceMail : SourceLocalActorContext
{
    private readonly SourceMailActorRef? _owner;
    private object? _payload;
    // While the receive is suspended a message that can be stored is
    // here. The codec is null for an int and a bool.
    private SourceFrameBlock? _saved;
    private char _savedKind;
    private SourceMessageCodec? _savedCodec;
    public long Sequence { get; }
    internal SourceMail(ActorContext actor, long sequence, object payload, SourceMailActorRef? owner = null) : base(actor)
    { Sequence = sequence; _payload = payload; _owner = owner; }

    /// <summary>Reads a message that waited in native memory. It runs as part
    /// of the receive, because an actor reference in the message is looked up
    /// in the running process, and a failure must fail only this receive.</summary>
    internal void EndWait()
    {
        if (_payload is SourceQueuedMessage waiting) _payload = waiting.Take(_owner?.CurrentVersion);
    }

    public bool Is<T>() => Payload is T;
    public T Value<T>() => Payload is T value ? value :
        throw new InvalidOperationException("Actor mail has a different message type or was already taken");
    public T TakeValue<T>()
    {
        T value = Value<T>();
        _payload = null;
        return value;
    }

    private object? Payload
    {
        get
        {
            if (_savedKind == '\0') return _payload;
            _payload = _savedKind switch
            {
                'i' => _saved!.Number(),
                'b' => _saved!.Number() != 0,
                _ => _savedCodec!.Decode(_saved!.Text())
            };
            DropSaved();
            return _payload;
        }
    }

    internal void Save()
    {
        SourceMessageCodec? codec = _payload is null ? null : SourceQueuedMessage.CodecOf(_payload);
        if (codec is null && _payload is not (long or bool)) return;
        SourceMailActorRef owner = _owner!.OpenFrame(null, false);
        char kind;
        switch (_payload)
        {
            case long number: owner.PutFrame(number); kind = 'i'; break;
            case bool flag: owner.PutFrame(flag ? 1 : 0); kind = 'b'; break;
            default: owner.PutFrame(codec!.Encode(_payload!)); kind = 's'; break;
        }
        _saved = owner.StoreFrame();
        _savedKind = kind;
        _savedCodec = codec;
        _payload = null;
    }

    internal void DropSaved()
    {
        if (_savedKind == '\0') return;
        _savedKind = '\0';
        _saved!.Release();
        _saved = null;
    }
}

/// <summary>Counts accepted messages until their receive finishes. Work a
/// receive sends is counted before that receive ends, so zero is quiescence.</summary>
internal sealed class SourceMailQuiescence
{
    private readonly object _gate = new();
    private long _pending;
    private TaskCompletionSource? _idle;
    internal void Add() { lock (_gate) ++_pending; }
    internal void Release(long count = 1)
    {
        TaskCompletionSource? idle = null;
        lock (_gate)
        {
            _pending -= count;
            if (_pending == 0) { idle = _idle; _idle = null; }
        }
        idle?.TrySetResult();
    }
    internal Task WhenIdle()
    {
        lock (_gate)
            return _pending == 0 ? Task.CompletedTask
                : (_idle ??= new(TaskCreationOptions.RunContinuationsAsynchronously)).Task;
    }
}

/// <summary>A general actor that receives ActorMail&lt;T&gt;. An ordinary actor
/// admits further receives while others are suspended; a serial actor admits
/// one at a time. Guest code only ever runs on this actor's physical turns.</summary>
public sealed class SourceMailActorRef
{
    internal const int DataCapacity = 512, MaximumLiveReceives = 64, MaximumRestarts = 3, MaximumTasks = 128;
    private static readonly long RestartWindow = 10 * System.Diagnostics.Stopwatch.Frequency;
    private enum Token : byte { Start, Int, Bool, Object, Resume, Pump, Stop, Upgrade, Snapshot, Limit }

    private readonly object _gate = new();
    private readonly ActorRuntime _runtime;
    private readonly string _name;
    // Null while the actor is only reserved: its mail waits.
    private Func<SourceLocalActorContext, Task<SourceMailActorBehavior>>? _factory;
    private readonly SourceMailQuiescence _quiescence;
    private readonly Action<string> _report;
    private readonly Func<Func<Task>, Task> _enter;
    private readonly int _capacity, _maximumLive;
    // Cancels what its receives wait for. Each restart after a cleanup has a new one.
    private CancellationTokenSource _ending = new();
    private readonly TaskCompletionSource _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource _done = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Dictionary<long, object> _objects = [];
    private readonly Dictionary<long, (Frame Scheduler, Task Task)> _resumes = [];
    // Turn-confined: messages held back while the live-receive limit is reached.
    private readonly Queue<(long Sequence, object Payload)> _deferred = [];
    private readonly HashSet<Frame> _live = [];
    // Resumptions held back while another frame must not be interleaved.
    private readonly Queue<(Frame Scheduler, Task Task)> _heldResumes = [];
    // The start or tear_down hook runs alone. A frame waiting for its own
    // implicit output keeps the turn: source order shows no suspension there.
    private Frame? _exclusive, _holder;
    private object?[]? _stored;
    private bool _pumpPosted, _stopRequested, _restarted;
    private readonly Queue<long> _failures = [];
    // Turn-confined: sends of the running turn. Each target already counts
    // them, so room is reserved; they are published when the turn commits.
    private readonly List<(SourceMailActorRef Target, long Sequence, byte[] Bytes)> _outbox = [];
    // Turn-confined: blocks for saved frames in this actor's heap. The heap
    // only shrinks from its end, so a block is reused for a later frame of its
    // size instead of being released.
    private const int MinimumFrame = 64, FrameChunk = 4096, MaximumScratch = 64 * 1024;
    private readonly List<ActorArenaHandle> _frameChunks = [];
    private readonly Stack<SourceFrameBlock>?[] _freeFrames = new Stack<SourceFrameBlock>?[32];
    private ArrayBufferWriter<byte> _frameScratch = new(256);
    private Task? _frameTask;
    private bool _frameOutput;
    private ActorRef _actor;
    private SourceMailActorBehavior? _behavior;
    private Exception? _failure;
    private long _nextSequence, _nextResume;
    private int _queued, _outstanding;
    // How many of the queued messages are an int or a bool. Those are only in
    // the physical mailbox, where an upgrade cannot look at them.
    private int _queuedInts, _queuedBools;
    private bool _stopping, _stopPosted, _ended, _dropped;
    // The program was told to stop, or main failed.
    private volatile bool _interrupted;
    // Then tear_down waits until no actor has a receive left.
    private bool _tearDownDue, _tearDownWaits, _tearDownSkipped;
    private readonly TaskCompletionSource _quiet = new(TaskCreationOptions.RunContinuationsAsynchronously);
    // Turn-confined: a receive threw, and the others clean up before the restart.
    private Exception? _recovering;
    // Turn-confined: ends what the cleanup of this incarnation waits for.
    private CancellationTokenSource? _cleaning, _recoveryLimit;
    private long _recoveries;
    // Turn-confined: unfinished tasks of its receives and hooks.
    private int _tasks;
    // The code this actor runs, and how often it was switched. An upgrade that
    // waits holds new receives back until the suspended ones have finished.
    private SourceActorVersion? _version;
    // What a rollout chose while the switch to another version was running.
    private (SourceActorVersion Version, SourceActorDrain Drain)? _next;
    private int _faults; // failed receives since the last switch
    private long _generation;
    private PendingUpgrade? _upgrade;
    private bool _upgradePosted;

    // Set for an actor whose state a host saves. It handles one message at a
    // time, and a failure ends it: the host starts it again from storage.
    private bool _durable;
    private Action<SourceMailActorRef>? _onEnd; // just before GetDone() completes
    private TaskCompletionSource<(object?[] State, IReadOnlyList<object> Outputs)>? _result;
    private List<object>? _outputs; // turn-confined, null outside a receive

    private sealed class PendingUpgrade(SourceActorVersion version, SourceActorDrain drain)
    {
        internal SourceActorVersion Version { get; } = version;
        internal SourceActorDrain Drain { get; } = drain;
        internal bool Running;
        // Its time is over, and whoever asked for it chose to give up what holds it back.
        internal bool Late;
        // Queued messages that only the old code can read, or -1 before the
        // actor's own turn has counted them. No such message is admitted later.
        internal int OldMail = -1;
        internal TaskCompletionSource<SourceActorUpgradeResult> Done { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    private SourceMailActorRef(ActorRuntime runtime, string name, int maximumLive, int capacity,
        SourceMailQuiescence quiescence, Action<string> report, Func<Func<Task>, Task> enter,
        Func<SourceLocalActorContext, Task<SourceMailActorBehavior>>? factory, SourceActorVersion? version = null)
    {
        _version = version;
        _runtime = runtime; _name = name; _maximumLive = maximumLive; _capacity = capacity;
        _quiescence = quiescence; _report = report; _enter = enter; _factory = factory;
    }

    public long Id { get; private init; }

    /// <summary>The actor with this number; a released one if it has ended and is gone.</summary>
    public static SourceMailActorRef OfId(long id) => SourceHttpEnvironment.MailActor(id);
    internal ActorRuntime.ActorWorkersSupervisor? Workers { get; private init; }
    // The actor whose guest code is running on this carrier, if any.
    internal static SourceMailActorRef? Current => (TaskScheduler.Current as Frame)?.Owner;

    // The actor whose turn this carrier is running right now, if any.
    internal static SourceMailActorRef? Running => Frame.Active?.Owner;
    internal static TaskScheduler? CurrentScheduler => Frame.Active;
    /// <summary>Ends what the running receive or hook waits for.</summary>
    internal CancellationToken Ending => Frame.Active is { } frame && frame.Owner == this ? frame.Ending : _ending.Token;
    /// <summary>The running receive begins or ends a cleanup because it failed.
    /// False if this is one of its tasks.</summary>
    internal static bool Unwind(bool begins)
    {
        if (Frame.Active is not { } frame || frame.Identity != SourceHttpEnvironment.TaskIdentity.Value) return false;
        frame.Failing += begins ? 1 : -1;
        return true;
    }
    internal CancellationToken Cleaning(CancellationToken ending) => (_cleaning ??= CancellationTokenSource.CreateLinkedTokenSource(ending)).Token;
    /// <summary>Completes once an interrupted actor has nothing left to do but tear_down.</summary>
    internal Task Quiet => _quiet.Task;

    /// <summary>Called for what leaves a block of guest code. True for a panic in
    /// an actor, which ends the receive at once.</summary>
    internal static bool NotePanic(Exception failure)
    {
        if (ActorRuntime.CurrentTurn is null || !SourceCleanup.IsPanic(failure)) return false;
        if (Frame.Active is { } frame) frame.Panic ??= failure;
        return true;
    }
    internal static bool Panicked => Frame.Active?.Panic is not null;

    internal void AddTask()
    {
        if (_tasks == MaximumTasks) throw new InvalidOperationException("actor " + _name + " has more than " + MaximumTasks + " unfinished tasks");
        ++_tasks;
    }
    internal void RemoveTask() => --_tasks;

    internal SocketReadinessReactor? OwnTimerReactor => _runtime.OwnTimerReactor(_actor);
    internal ActorContext FrameTurn => Frame.Active is { } frame && frame.Owner == this ? frame.Turn
        : throw new InvalidOperationException("Saved frame belongs to another actor turn");

    internal SourceMailActorRef OpenFrame(Task? task, bool output)
    {
        _frameScratch.ResetWrittenCount();
        _frameTask = task;
        _frameOutput = output;
        return this;
    }

    internal void PutFrame(long value)
    {
        BinaryPrimitives.WriteInt64LittleEndian(_frameScratch.GetSpan(sizeof(long)), value);
        _frameScratch.Advance(sizeof(long));
    }

    internal void PutFrame(string value)
    {
        PutFrame(value.Length);
        _frameScratch.Write(MemoryMarshal.AsBytes(value.AsSpan()));
    }

    /// <summary>Moves the collected values into this actor's heap.</summary>
    internal SourceFrameBlock StoreFrame()
    {
        ActorContext turn = FrameTurn;
        ReadOnlySpan<byte> bytes = _frameScratch.WrittenSpan;
        int size = BitOperations.Log2(BitOperations.RoundUpToPowerOf2((uint)Math.Max(MinimumFrame, bytes.Length)));
        Stack<SourceFrameBlock> free = _freeFrames[size] ??= new();
        if (free.Count == 0)
        {
            // Small frames share one allocation, so deep calls do not use up
            // the actor's allocation slots.
            int length = Math.Max(1 << size, FrameChunk);
            ActorArenaHandle chunk = turn.AllocatePersistent(length);
            _frameChunks.Add(chunk);
            for (int at = length - (1 << size); at >= 0; at -= 1 << size) free.Push(new(this, chunk, at, size));
        }
        SourceFrameBlock block = free.Pop();
        block.Store(turn, bytes, _frameTask, _frameOutput);
        _frameTask = null;
        if (_frameScratch.Capacity > MaximumScratch) _frameScratch = new(256);
        else _frameScratch.Clear();
        return block;
    }

    internal void ReuseFrame(SourceFrameBlock block) => _freeFrames[block.Size]!.Push(block);

    private void ReleaseFrames(ActorContext turn)
    {
        for (int i = _frameChunks.Count - 1; i >= 0; --i) turn.ReleasePersistent(_frameChunks[i]);
        _frameChunks.Clear();
        Array.Clear(_freeFrames);
    }

    // Stands in for an actor whose record was already released.
    internal static SourceMailActorRef Released()
    {
        var actor = new SourceMailActorRef(null!, "released", 1, 1, new(), _ => { }, null!, null!) { _ended = true, _stopping = true };
        actor._ready.TrySetException(new InvalidOperationException("Actor has ended"));
        _ = actor._ready.Task.Exception;
        actor._done.TrySetResult();
        return actor;
    }

    internal static SourceMailActorRef Spawn(long id, ActorRuntime runtime, HostContinuationScheduler scheduler, ActorKind kind,
        string name, bool serial, SourceMailQuiescence quiescence, Action<string> report, Func<Func<Task>, Task> enter,
        Func<SourceLocalActorContext, Task<SourceMailActorBehavior>>? factory,
        ActorRuntime.ActorWorkersSupervisor? workers = null, int mailboxCapacity = 0, bool nested = false, SourceActorVersion? version = null, string type = "", Func<int, ulong?>? key = null)
    {
        var actor = new SourceMailActorRef(runtime, name, serial ? 1 : MaximumLiveReceives,
            mailboxCapacity == 0 ? DataCapacity : Math.Min(1024, mailboxCapacity), quiescence, report, enter, factory, version) { Id = id, Workers = workers, Type = type, _key = key };
        // The DATA bound is enforced here. The runtime mailbox stays wider so
        // full DATA can never refuse a resumption or a stop.
        string? own = kind == ActorKind.Private ? name : null;
        actor._actor = nested ? runtime.SpawnFromTurn(workers, kind, actor.Dispatch, own)
            : workers is not null ? runtime.SpawnUnderWorkers(workers, kind, actor.Dispatch, ownPool: own)
            : own is not null ? runtime.SpawnInOwnPool(kind, own, actor.Dispatch)
            : runtime.Spawn(kind, actor.Dispatch);
        Task retirement = runtime.ObserveTermination(actor._actor);
        _ = scheduler.Run(() => actor.ObserveRetirementAsync(retirement));
        if (factory is not null) runtime.PostHostMessage(actor._actor, [(byte)Token.Start]);
        return actor;
    }

    /// <summary>The type that `atto deploy` knows this actor by, also before it starts.</summary>
    internal string Type { get; private init; } = "";

    // The keys of the arguments it was first started with.
    private Func<int, ulong?>? _key;
    private (int Argument, ulong? Value) _keyUsed;

    /// <summary>What a rollout chooses this actor by: itself, or with
    /// <paramref name="argument"/> that start argument. Null if it has none yet.</summary>
    internal ulong? RolloutKey(int argument)
    {
        if (argument == 0) return (ulong)Id;
        lock (_gate)
        {
            if (_key is null) return null;
            if (_keyUsed.Argument != argument) _keyUsed = (argument, _key(argument));
            return _keyUsed.Value;
        }
    }

    internal void StartReserved(Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory, SourceActorVersion? version, SourceActorStart? chosen, Func<int, ulong?>? key)
    {
        lock (_gate)
        {
            if (_factory is not null || _dropped) throw new InvalidOperationException("Actor slot was already spawned or dropped");
            _key = key;
            // It may have mail that only the program that reserved it can read.
            bool now = chosen is not null && CountOldMailLocked(chosen.Version) == 0;
            (_factory, _version) = now ? (chosen!.Factory, chosen.Version) : (factory, version);
            if (_ended) return;
            _runtime.PostHostMessage(_actor, [(byte)Token.Start]);
            if (now) return;
        }
        if (chosen is not null) MoveTo(chosen.Version, chosen.Drain);
    }

    /// <summary>Ends an actor that was reserved and never spawned. Mail that
    /// waited for it is discarded.</summary>
    internal void DropReserved()
    {
        lock (_gate)
        {
            if (_factory is not null || _dropped) return;
            _dropped = _stopping = true;
            if (!_ended) PostStopLocked();
        }
    }

    /// <summary>An actor whose state a host saves. Its code has to be given by <paramref name="factory"/>.</summary>
    internal static SourceMailActorRef SpawnDurable(ActorRuntime runtime, HostContinuationScheduler scheduler, SourceActorVersion version,
        Action<string> report, Func<Func<Task>, Task> enter, Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory,
        Action<SourceMailActorRef> ended)
    {
        var actor = new SourceMailActorRef(runtime, version.Name, 1, 1, new(), report, enter, factory, version) { _durable = true, _onEnd = ended };
        actor._actor = runtime.Spawn(version.Kind, actor.Dispatch);
        Task retirement = runtime.ObserveTermination(actor._actor);
        _ = scheduler.Run(() => actor.ObserveRetirementAsync(retirement));
        runtime.PostHostMessage(actor._actor, [(byte)Token.Start]);
        return actor;
    }

    /// <summary>Handles one message. The result is the state and the outputs
    /// after it, and nothing else may be asked of the actor before that.</summary>
    internal Task<(object?[] State, IReadOnlyList<object> Outputs)> RunDurableAsync(object message) => Expect(() =>
    {
        if (Admit(message).Error is { } refused) throw new InvalidOperationException(refused.Message);
    });

    /// <summary>The state between two messages.</summary>
    internal async Task<object?[]> SnapshotAsync() =>
        (await Expect(() => _runtime.PostHostMessage(_actor, [(byte)Token.Snapshot])).ConfigureAwait(false)).State;

    private Task<(object?[] State, IReadOnlyList<object> Outputs)> Expect(Action ask)
    {
        var result = new TaskCompletionSource<(object?[], IReadOnlyList<object>)>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_gate)
        {
            if (_ended) throw new InvalidOperationException("Actor " + _name + " has ended");
            _result = result;
        }
        ask();
        return result.Task;
    }

    private void StageResult(ActorContext context)
    {
        object?[] state = _behavior!.State?.ExportCommitted(context) ?? [];
        IReadOnlyList<object> outputs = _outputs ?? [];
        _outputs = null;
        TaskCompletionSource<(object?[], IReadOnlyList<object>)>? result;
        lock (_gate) (result, _result) = (_result, null);
        context.StageHostReply(() => result?.TrySetResult((state, outputs)),
            () => result?.TrySetException(new InvalidOperationException("Actor " + _name + " did not finish its turn")));
    }

    /// <summary>Ends the actor at once: what it still does is not wanted, and
    /// tear_down does not run, because its key lives on in storage.</summary>
    internal void Abandon()
    {
        lock (_gate)
        {
            if (_ended) return;
            _ended = _stopping = true;
            _result?.TrySetException(new OperationCanceledException("Actor " + _name + " was abandoned"));
            _result = null;
        }
        _ending.Cancel();
        try { _runtime.Stop(_actor); } catch (InvalidOperationException) { } // it has ended meanwhile
    }

    /// <summary>What <c>self.send</c> does. The host gets the outputs of a receive once they are saved.</summary>
    public static void Output(object value)
    {
        if (Running?._outputs is not { } outputs)
            throw new InvalidOperationException("self.send works only while a saved actor handles a message");
        if (outputs.Count == MaximumOutputs) throw new InvalidOperationException("one message has more than " + MaximumOutputs + " outputs");
        outputs.Add(value);
    }

    private const int MaximumOutputs = 4096;

    /// <summary>What source code awaits. It stops waiting when its task or the program is stopped.</summary>
    public Task GetReady() => SourceHttpEnvironment.UntilStopped(_ready.Task);
    public Task GetDone() => SourceHttpEnvironment.UntilStopped(_done.Task);
    internal Task Ready => _ready.Task;
    internal Task Done => _done.Task;

    public SourceOperation<SourceSendAck, SourceSendError> Send<T>(T message) where T : notnull => Admit(message);

    /// <summary>Tries to put one message into this actor's mailbox.</summary>
    internal SourceOperation<SourceSendAck, SourceSendError> Admit(object message)
    {
        lock (_gate)
        {
            if (_ended || _dropped) return Refuse(3, "TERMINATED: actor " + _name + " has ended");
            if (_stopping) return Refuse(2, "CLOSED: actor " + _name + " is stopping");
            SourceMessageCodec? codec = message is long or bool ? null : SourceQueuedMessage.CodecOf(message);
            string? text = null;
            try
            {
                // What a sender in another program version may send now. After
                // `Ok` a message is never given to code that cannot read it.
                if (_upgrade?.Version.Reads(message, codec, ref text) == false)
                    return Refuse(2, "CLOSED: actor " + _name + " does not take this version of the message");
                if (_version?.Reads(message, codec, ref text) == false)
                    return _upgrade is not null ? Refuse(1, "FULL: actor " + _name + " does not take this message yet")
                        : Refuse(2, "CLOSED: actor " + _name + " does not take this version of the message");
            }
            catch (Exception error) when (error is OutOfMemoryException or OverflowException)
            {
                return Refuse(4, "QUOTA: no memory for a message to actor " + _name);
            }
            if (_queued >= _capacity) return Refuse(1, "FULL: mailbox of actor " + _name + " is full");
            long sequence = _nextSequence;
            Token token = message switch { long => Token.Int, bool => Token.Bool, _ => Token.Object };
            byte[] bytes = new byte[token switch { Token.Int => 17, Token.Bool => 10, _ => 9 }];
            bytes[0] = (byte)token;
            BinaryPrimitives.WriteInt64LittleEndian(bytes.AsSpan(1), sequence);
            if (token == Token.Int) BinaryPrimitives.WriteInt64LittleEndian(bytes.AsSpan(9), (long)message);
            else if (token == Token.Bool) bytes[9] = (bool)message ? (byte)1 : (byte)0;
            else if (codec is not null)
            {
                try { _objects.Add(sequence, SourceQueuedMessage.Store(text ?? codec.Encode(message), codec, _runtime)); }
                catch (Exception error) when (error is InvalidOperationException or OutOfMemoryException or OverflowException)
                {
                    return Refuse(4, "QUOTA: no memory for a message to actor " + _name);
                }
            }
            else _objects.Add(sequence, message);
            // Count before publication: the actor may finish at once.
            _quiescence.Add();
            if (Current is { } sender) sender._outbox.Add((this, sequence, bytes));
            else if (ActorRuntime.CurrentTurn is { } turn)
                turn.StageHostSend(() => PublishReserved(sequence, bytes), () => DiscardReserved(sequence, token));
            else
            {
                try { _runtime.PostHostMessage(_actor, bytes); }
                catch (InvalidOperationException)
                {
                    DropObject(sequence);
                    _quiescence.Release();
                    return Refuse(1, "FULL: mailbox of actor " + _name + " cannot admit the message");
                }
            }
            ++_nextSequence; ++_queued; ++_outstanding;
            if (token == Token.Int) ++_queuedInts; else if (token == Token.Bool) ++_queuedBools;
            return SourceOperation<SourceSendAck, SourceSendError>.Success(new SourceSendAck(sequence));
        }
    }

    private static SourceOperation<SourceSendAck, SourceSendError> Refuse(long code, string message) =>
        SourceOperation<SourceSendAck, SourceSendError>.Failure(new SourceSendError(code, message));

    private void PublishReserved(long sequence, byte[] bytes)
    {
        lock (_gate)
        {
            if (_ended) return;
            _runtime.PostHostMessage(_actor, bytes);
        }
    }

    private void DropObject(long sequence)
    {
        if (_objects.Remove(sequence, out object? message)) (message as SourceQueuedMessage)?.Free();
    }

    private void FreeObjectsLocked()
    {
        foreach (object message in _objects.Values) (message as SourceQueuedMessage)?.Free();
        _objects.Clear();
    }

    private void DiscardReserved(long sequence, Token token)
    {
        lock (_gate)
        {
            if (_ended) return;
            LeaveQueueLocked(token, _objects.GetValueOrDefault(sequence));
            DropObject(sequence);
            // The upgrade may have waited only for this message.
            if (_upgrade is { OldMail: 0 } or { Late: true })
                try { _runtime.PostHostMessage(_actor, [(byte)Token.Upgrade]); }
                catch (InvalidOperationException) { }
            if (--_outstanding == 0 && _stopping) PostStopLocked();
        }
        _quiescence.Release();
    }

    private void LeaveQueueLocked(Token token, object? message)
    {
        --_queued;
        if (token == Token.Int) --_queuedInts; else if (token == Token.Bool) --_queuedBools;
        if (_upgrade is { OldMail: > 0 } pending && !Reads(pending.Version, token, message)) --pending.OldMail;
    }

    private static bool Reads(SourceActorVersion version, Token token, object? message) =>
        token == Token.Object ? (message as SourceQueuedMessage)?.ReadableBy(version) != false : version.ReadsScalar(token == Token.Bool);

    // Messages of a sender whose turn has not ended yet count too: `send` has
    // already returned `Ok` for them.
    private int CountOldMailLocked(SourceActorVersion next) =>
        (next.ReadsScalar(false) ? 0 : _queuedInts) + (next.ReadsScalar(true) ? 0 : _queuedBools) +
        _objects.Values.Concat(_deferred.Select(waiting => waiting.Payload)).Count(message => !Reads(next, Token.Object, message));

    // State and outbound mail commit together, or neither does.
    private void CommitTurn()
    {
        _behavior?.State?.Commit();
        foreach (var (target, sequence, bytes) in _outbox) target.PublishReserved(sequence, bytes);
        _outbox.Clear();
    }

    private void DiscardOutbox()
    {
        foreach (var (target, sequence, bytes) in _outbox) target.DiscardReserved(sequence, (Token)bytes[0]);
        _outbox.Clear();
    }

    /// <summary>Graceful: closes admission, lets accepted messages finish, then
    /// runs tear_down on the actor's own turn.</summary>
    public void Stop()
    {
        lock (_gate)
        {
            if (_stopping || _ended) return;
            _stopping = true;
            if (_outstanding == 0) PostStopLocked();
        }
    }

    /// <summary>Ends the actor because the program was told to stop: waits are
    /// cancelled, mail it has not begun is dropped, and then tear_down runs.</summary>
    internal void Interrupt()
    {
        CancellationTokenSource ending;
        lock (_gate)
        {
            if (_interrupted || _ended) return;
            ending = _ending;
            _interrupted = _stopping = true;
            if (_outstanding == 0) PostStopLocked();
            else
            {
                try { _runtime.PostHostMessage(_actor, [(byte)Token.Pump]); }
                catch (InvalidOperationException) { } // its next turn sees it
            }
        }
        ending.Cancel();
    }

    /// <summary>Lets an interrupted actor run tear_down, or end without it.</summary>
    internal void ReleaseTearDown(bool run)
    {
        lock (_gate)
        {
            if (_tearDownDue || _ended) return;
            _tearDownDue = true;
            _tearDownSkipped = !run;
            if (!_tearDownWaits) return;
            try { _runtime.PostHostMessage(_actor, [(byte)Token.Stop]); }
            catch (InvalidOperationException) { try { _runtime.Stop(_actor); } catch (InvalidOperationException) { } }
        }
    }

    /// <summary>How many messages it dropped because the program had failed or
    /// was told to stop. Final once the actor is done.</summary>
    internal int Unhandled { get { lock (_gate) return _unhandled; } }
    private int _unhandled;

    private void Drop(object payload)
    {
        lock (_gate)
        {
            LeaveQueueLocked(TokenOf(payload), payload);
            if (_interrupted) ++_unhandled;
        }
        (payload as SourceQueuedMessage)?.Free();
        Settle(1);
    }

    // What the cancelled code did while it cleaned up counts.
    private void EndCancelled(ActorContext context, Frame frame, bool commit)
    {
        frame.Retired = true;
        frame.InTurn(context, static mail => mail.DropSaved());
        if (_holder == frame) _holder = null;
        if (commit) CommitTurn();
        else UndoTurn(context);
        if (frame.Completed is not null) { End(context); return; }
        Leave(context, frame);
        SchedulePump();
    }

    // The receive is over. The last one before a restart makes way for it.
    private void Leave(ActorContext context, Frame frame)
    {
        _live.Remove(frame);
        Settle(1);
        if (_recovering is not null && _live.Count == 0) Recovered(context);
    }

    // Nothing of this incarnation runs again, so this only lets go of timers and I/O.
    private void StopCleaning()
    {
        _cleaning?.Cancel();
        _cleaning = null;
    }

    private void UndoTurn(ActorContext context)
    {
        DiscardOutbox();
        _behavior?.State?.Rollback(context);
    }

    private void PostStopLocked()
    {
        if (_stopPosted) return;
        _stopPosted = true;
        try { _runtime.PostHostMessage(_actor, [(byte)Token.Stop]); }
        catch (InvalidOperationException) { try { _runtime.Stop(_actor); } catch (InvalidOperationException) { } }
    }

    private void Dispatch(ActorContext context, ReadOnlyMemory<byte> memory)
    {
        ReadOnlySpan<byte> bytes = memory.Span;
        var token = (Token)bytes[0];
        switch (token)
        {
            case Token.Start: Start(context); return;
            case Token.Pump: Pump(context); return;
            case Token.Upgrade: Upgrade(context); return;
            case Token.Snapshot: StageResult(context); return;
            case Token.Limit:
                if (_recovering is not null && _recoveries == BinaryPrimitives.ReadInt64LittleEndian(bytes[1..])) Recovered(context);
                return;
            case Token.Stop:
                _stopRequested = true;
                if (_exclusive is null) BeginTearDown(context);
                return;
            case Token.Resume:
            {
                (Frame Scheduler, Task Task) resume;
                lock (_gate)
                    if (!_resumes.Remove(BinaryPrimitives.ReadInt64LittleEndian(bytes[1..]), out resume)) return;
                if (_holder is not null && !(_holder == resume.Scheduler && resume.Task is OutputSegment)) _heldResumes.Enqueue(resume);
                else Run(context, resume.Scheduler, resume.Task);
                return;
            }
        }
        long sequence = BinaryPrimitives.ReadInt64LittleEndian(bytes[1..]);
        object? payload;
        lock (_gate)
        {
            if (_ended) return;
            payload = token switch
            {
                Token.Int => BinaryPrimitives.ReadInt64LittleEndian(bytes[9..]),
                Token.Bool => bytes[9] != 0,
                _ => _objects.Remove(sequence, out object? moved) ? moved : null
            };
        }
        if (payload is null) throw new InvalidOperationException("Actor mail lost its payload");
        if (_interrupted) Drop(payload);
        else if (!CanBegin || _deferred.Count != 0 || _heldResumes.Count != 0)
        {
            _deferred.Enqueue((sequence, payload));
            if (_upgrade is { Late: true }) SchedulePump();
        }
        else Begin(context, sequence, payload);
    }

    private bool CanBegin => _exclusive is null && _holder is null && _recovering is null && _behavior is not null && _live.Count < _maximumLive &&
        _upgrade is null or { OldMail: > 0, Late: false };
    private bool Idle => _exclusive is null && _holder is null && _recovering is null && _behavior is not null && _live.Count == 0 &&
        _heldResumes.Count == 0 && !_stopRequested;
    // A suspended receive that can be told to end.
    private bool GivesWay => _upgrade is { Late: true } && !_interrupted && !_stopRequested && _behavior is not null &&
        _exclusive is null && _holder is null && _recovering is null && _live.Any(static frame => frame.CanBeCut);
    // Nothing of the old code is left. A late upgrade gives up messages that only it can read, but
    // not before all of them are here: the turn that sends one may still fail.
    private bool CanSwitch(PendingUpgrade pending) => Idle &&
        (pending.OldMail == 0 || pending.Late && pending.OldMail == _deferred.Count(waiting => !Reads(pending.Version, waiting.Payload)));
    private static bool Reads(SourceActorVersion version, object payload) => Reads(version, TokenOf(payload), payload);
    private static Token TokenOf(object payload) => payload switch { long => Token.Int, bool => Token.Bool, _ => Token.Object };
    internal SourceActorVersion? CurrentVersion => _version;

    internal SourceActorStatus? Status()
    {
        lock (_gate) return _ended || _dropped ? null : new(Id, _name, _generation, _upgrade is not null, _version, _queued);
    }

    internal async Task<SourceActorUpgradeResult> UpgradeAsync(SourceActorVersion version, long generation, SourceActorDrain drain)
    {
        SourceActorUpgradeResult Now(SourceActorUpgradeOutcome outcome, params IReadOnlyList<string> reasons) =>
            new(outcome, _generation, reasons);
        PendingUpgrade pending;
        lock (_gate)
        {
            if (_ended || _dropped) return Now(SourceActorUpgradeOutcome.ActorEnded);
            if (_upgrade is not null || generation != _generation) return Now(SourceActorUpgradeOutcome.StaleGeneration);
            if (_version is null) return Now(SourceActorUpgradeOutcome.Refused, "E_UPGRADE_SEAM_INCOMPATIBLE: actor " + _name + ": its version is unknown");
            if (_version.RefusalsInMemoryTo(version) is { Count: > 0 } reasons) return Now(SourceActorUpgradeOutcome.Refused, reasons);
            if (BeginUpgradeLocked(version, drain) is not { } begun)
                return Now(SourceActorUpgradeOutcome.Refused, "E_UPGRADE_BUSY: the mailbox of actor " + _name + " cannot admit the request");
            pending = begun;
        }
        await ExpireAsync(pending).ConfigureAwait(false);
        return await pending.Done.Task.ConfigureAwait(false);
    }

    private PendingUpgrade? BeginUpgradeLocked(SourceActorVersion version, SourceActorDrain drain)
    {
        var pending = _upgrade = new(version, drain);
        try { _runtime.PostHostMessage(_actor, [(byte)Token.Upgrade]); }
        catch (InvalidOperationException) { return _upgrade = null; }
        return pending;
    }

    /// <summary>Gives up on a switch that is still waiting when its time is over,
    /// or makes the actor give way and lets its cleanup have that time once more.</summary>
    private async Task ExpireAsync(PendingUpgrade pending)
    {
        do
        {
            using var over = new CancellationTokenSource();
            if (await Task.WhenAny(pending.Done.Task, Task.Delay(pending.Drain.Time, over.Token)).ConfigureAwait(false) == pending.Done.Task)
            {
                over.Cancel();
                return;
            }
        }
        while (BecomesLate(pending));
        lock (_gate)
        {
            if (_upgrade != pending || pending.Running) return;
            AbandonUpgradeLocked(pending, SourceActorUpgradeOutcome.DrainTimeout);
        }
        pending.Version.Tally?.Fail();
        _report("actor " + _name + " kept its code: it did not finish its receives and old mail in time");
    }

    private bool BecomesLate(PendingUpgrade pending)
    {
        lock (_gate)
        {
            if (_upgrade != pending || pending.Running || pending.Late || pending.Drain.Cancel is null) return false;
            pending.Late = true;
            try { _runtime.PostHostMessage(_actor, [(byte)Token.Upgrade]); }
            catch (InvalidOperationException) { } // its next turn sees it
            return true;
        }
    }

    // On the old code: cancelled receives run their cleanup, and what that writes to
    // the state moves along. Messages that only this code can read stay until the
    // switch. Receives that begin later, if the actor keeps its code after all, are
    // not cancelled.
    private void GiveWay(ActorContext context)
    {
        SourceActorLosses losses;
        CancellationTokenSource? ending = null;
        int cancelled = 0;
        lock (_gate)
        {
            if (_interrupted || _upgrade is not { Late: true, Drain.Cancel: { } counted }) return;
            losses = counted;
            foreach (Frame frame in _live)
                if (frame.CanBeCut) { frame.Cut = true; ++cancelled; }
            if (cancelled != 0) (ending, _ending) = (_ending, new());
        }
        if (cancelled == 0) return;
        losses.Add(cancelled, 0);
        ReportLate(cancelled, 0);
        ending?.Cancel();
    }

    private void ReportLate(int cancelled, int lost) =>
        _report("actor " + _name + " changes its code late: receives cancelled=" + cancelled + " messages lost=" + lost);

    // The actor has its new code. What only the old one could read is lost.
    private int DropOldMailLocked(PendingUpgrade pending)
    {
        int lost = 0;
        for (int left = _deferred.Count; left > 0; --left)
        {
            var waiting = _deferred.Dequeue();
            if (Reads(pending.Version, waiting.Payload)) { _deferred.Enqueue(waiting); continue; }
            Drop(waiting.Payload);
            ++lost;
        }
        if (lost != 0) pending.Drain.Cancel!.Add(0, lost);
        return lost;
    }

    private void AbandonUpgradeLocked(PendingUpgrade pending, SourceActorUpgradeOutcome outcome)
    {
        _upgrade = null;
        pending.Done.TrySetResult(new(outcome, _generation, []));
        // Messages that waited for the switch continue on the old code.
        try { _runtime.PostHostMessage(_actor, [(byte)Token.Upgrade]); }
        catch (InvalidOperationException) { }
    }

    /// <summary>Asks for the code that a rollout chose, and returns at once.
    /// Messages sent from now on run on it, unless the switch fails. An earlier
    /// choice that is still waiting no longer counts.</summary>
    internal void MoveTo(SourceActorVersion version, SourceActorDrain drain)
    {
        PendingUpgrade? begun;
        lock (_gate)
        {
            _next = null;
            // A reserved actor has no code yet, and gets it when it is spawned.
            if (_ended || _dropped || _stopping || _version is null) return;
            if (_upgrade is { } pending)
            {
                if (ReferenceEquals(pending.Version, version)) return;
                if (pending.Running) { _next = (version, drain); return; }
                AbandonUpgradeLocked(pending, SourceActorUpgradeOutcome.Superseded);
            }
            if (ReferenceEquals(_version, version) || _version.RefusalsInMemoryTo(version).Count != 0) return;
            begun = BeginUpgradeLocked(version, drain);
        }
        if (begun is not null) _ = ExpireAsync(begun);
    }

    /// <param name="Version">Null while the actor is only reserved.</param>
    /// <param name="Next">The code it is waiting to switch to.</param>
    internal readonly record struct Member(SourceActorVersion? Version, SourceActorVersion? Next, int Faults);

    /// <summary>Null for an actor that is ending or has ended.</summary>
    internal Member? Observe()
    {
        lock (_gate) return _ended || _dropped || _stopping ? null : new Member(_version, _upgrade?.Version, _faults);
    }

    private void Upgrade(ActorContext context)
    {
        _upgradePosted = false;
        PendingUpgrade? pending;
        lock (_gate)
            if (!_ended && _upgrade is { OldMail: < 0 } begun) begun.OldMail = CountOldMailLocked(begun.Version);
        if (!_ended && GivesWay) GiveWay(context);
        lock (_gate)
        {
            pending = _ended ? null : _upgrade;
            if (pending is { OldMail: < 0 }) pending.OldMail = CountOldMailLocked(pending.Version);
            if (pending is not null && !CanSwitch(pending)) pending = null;
            if (pending is not null) pending.Running = true;
        }
        if (pending is not null) Switch(context, pending);
        SchedulePump();
    }

    // Nothing of the old code is suspended here. The migration works on copies,
    // so whatever it does, the old values are still there to go back to.
    private void Switch(ActorContext context, PendingUpgrade pending)
    {
        SourceActorVersion from = _version!, to = pending.Version;
        SourceActorState? state = _behavior!.State;
        object?[] old = state?.ExportCommitted(context) ?? [];
        var outcome = SourceActorUpgradeOutcome.Committed;
        string[] reasons = [];
        object?[] values = [];
        try { InContext(() => values = from.Migrate(to, old)); }
        catch (Exception failure)
        {
            outcome = SourceActorUpgradeOutcome.MigrationFailed;
            reasons = [failure.Message];
        }
        if (outcome == SourceActorUpgradeOutcome.Committed)
        {
            StopCleaning();
            // The heap only shrinks from its end, so the old state goes first.
            ReleaseFrames(context);
            state?.Release(context);
            _behavior = null;
            try { Resume(context, to, values); }
            catch (Exception failure)
            {
                outcome = SourceActorUpgradeOutcome.MigrationFailed;
                reasons = [failure.Message];
                try { Resume(context, from, old); }
                catch (Exception lost) { _failure = lost; End(context); return; }
            }
        }
        long generation;
        int discarded = 0;
        (SourceActorVersion Version, SourceActorDrain Drain)? next;
        lock (_gate)
        {
            if (pending.Late && outcome == SourceActorUpgradeOutcome.Committed) discarded = DropOldMailLocked(pending);
            _upgrade = null;
            next = _next;
            if (outcome == SourceActorUpgradeOutcome.Committed)
            {
                _version = to;
                _factory = to.Restart;
                _faults = 0;
                ++_generation;
            }
            generation = _generation;
        }
        if (discarded != 0) ReportLate(0, discarded);
        if (reasons.Length != 0)
        {
            to.Tally?.Fail();
            _report("actor " + _name + " kept its code after a failed upgrade: " + reasons[0]);
        }
        var result = new SourceActorUpgradeResult(outcome, generation, reasons);
        context.StageHostReply(() => pending.Done.TrySetResult(result),
            () => pending.Done.TrySetResult(result with { Outcome = SourceActorUpgradeOutcome.ActorEnded }));
        if (next is { } chosen) MoveTo(chosen.Version, chosen.Drain);
    }

    private void Resume(ActorContext context, SourceActorVersion version, object?[] values)
    {
        var resumed = new SourceLocalActorContext(context) { Stored = values };
        SourceMailActorBehavior? behavior = null;
        InContext(() => behavior = version.Resume(resumed));
        if (behavior!.State is { } state)
        {
            state.TurnScoped = true;
            state.Commit();
        }
        _behavior = behavior;
    }

    // Nothing here suspends, so the task is complete when it is returned.
    private void InContext(Action body) => GuestAwaitResults.ObserveCompleted(_enter(() => { body(); return Task.CompletedTask; }));

    private void Start(ActorContext context)
    {
        if (_interrupted) { End(context); return; }
        var start = new SourceLocalActorContext(context) { Stored = _stored, Restarted = _restarted };
        _stored = null;
        BeginExclusive(context, start, async () => _behavior = await _factory!(start), Started);
    }

    private void Started(ActorContext context)
    {
        if (_behavior!.State is { } state)
        {
            state.TurnScoped = true;
            state.Commit();
        }
        context.StageHostReply(() => _ready.TrySetResult(),
            () => _ready.TrySetException(new InvalidOperationException("Actor " + _name + " start was discarded")));
        if (_stopRequested) BeginTearDown(context);
    }

    private void BeginTearDown(ActorContext context)
    {
        if (_ended) return;
        if (_behavior?.TearDown is not { } hook) { End(context); return; }
        lock (_gate)
        {
            _tearDownWaits = _interrupted && !_tearDownDue;
            if (!_tearDownWaits) _tearDownDue = true;
        }
        _quiet.TrySetResult();
        if (_tearDownWaits) return;
        if (_tearDownSkipped) { End(context); return; }
        var teardown = new SourceLocalActorContext(context);
        BeginExclusive(context, teardown, () => hook(teardown), End);
    }

    private void BeginExclusive(ActorContext context, SourceLocalActorContext frameContext, Func<Task> body,
        Action<ActorContext> completed)
    {
        var frame = new Frame(this, frameContext, completed);
        _exclusive = frame;
        Begin(context, frame, body);
    }

    private void Begin(ActorContext context, long sequence, object payload)
    {
        lock (_gate) LeaveQueueLocked(TokenOf(payload), payload);
        var mail = new SourceMail(context, sequence, payload, this);
        var frame = new Frame(this, mail, null);
        _live.Add(frame);
        if (_durable) _outputs = [];
        SourceMailActorBehavior behavior = _behavior!;
        Begin(context, frame, () => { mail.EndWait(); return behavior.RunReceive(mail); });
    }

    private void Begin(ActorContext context, Frame frame, Func<Task> body)
    {
        CancellationToken prior = SourceHttpEnvironment.TaskCancellation.Value;
        SourceHttpEnvironment.TaskCancellation.Value = frame.Ending;
        // Only tear_down still begins after an interrupt, and it may wait.
        Func<Task> entered = !_interrupted ? body : () => { new SourceCleanup().Enter(); return body(); };
        frame.Identity = SourceHttpEnvironment.TaskIdentity.Value;
        try { frame.Entry = new Task(() => frame.Body = _enter(entered), CancellationToken.None, TaskCreationOptions.DenyChildAttach); }
        finally { SourceHttpEnvironment.TaskCancellation.Value = prior; }
        Run(context, frame, frame.Entry);
    }

    private void Run(ActorContext context, Frame frame, Task segment)
    {
        if (_ended || frame.Retired) return;
        if (_holder == frame) _holder = null;
        frame.RunTurn(context, segment);
        if (frame.Panic is { } panic)
        {
            if (frame.Completed is null) Fail(context, frame, panic);
            else FailHook(context, frame, panic);
            return;
        }
        Task outcome = frame.Body ?? frame.Entry;
        if (outcome.IsFaulted || outcome.IsCanceled)
        {
            Exception failure = outcome.Exception?.InnerException ?? new OperationCanceledException("actor turn was cancelled");
            bool cancelled = failure is OperationCanceledException;
            if (cancelled && (_interrupted || _recovering is not null || frame.Ending.IsCancellationRequested)) { EndCancelled(context, frame, commit: true); return; }
            if ((_recovering is not null || frame.Cut) && !SourceCleanup.IsPanic(failure)) { EndCancelled(context, frame, commit: false); return; }
            if (frame.Completed is null) Fail(context, frame, failure);
            else FailHook(context, frame, failure);
            return;
        }
        if (outcome.IsCompleted)
        {
            frame.Retired = true;
            frame.InTurn(context, static mail => mail.DropSaved());
            if (_holder == frame) _holder = null;
            CommitTurn();
            if (frame.Completed is { } completed)
            {
                _exclusive = null;
                completed(context);
            }
            else
            {
                _version?.Tally?.Complete();
                if (_durable) StageResult(context);
                Leave(context, frame);
            }
        }
        else
        {
            try { frame.InTurn(context, static mail => mail.Save()); }
            catch (InvalidOperationException full) { Fail(context, frame, full); return; }
            // An explicit suspension is a commit point; held output is not.
            if (_holder != frame) CommitTurn();
        }
        SchedulePump();
    }

    private void FailHook(ActorContext context, Frame frame, Exception failure)
    {
        // A failed start settles READY and DONE; it is never restarted.
        DiscardOutbox();
        _version?.Tally?.Fail();
        _failure = failure;
        frame.Retired = true;
        _ready.TrySetException(new SourceActorFailureException("actor " + _name + " failed to start: " + failure.Message, failure));
        _ = _ready.Task.Exception;
        End(context);
    }

    private void SchedulePump()
    {
        if (!_ended && !_upgradePosted && (_upgrade is { } pending && (pending.OldMail < 0 && Idle || CanSwitch(pending)) || GivesWay))
        {
            _upgradePosted = true;
            try { _runtime.PostHostMessage(_actor, [(byte)Token.Upgrade]); }
            catch (InvalidOperationException) { _upgradePosted = false; }
        }
        if (_ended || _pumpPosted || _holder is not null ||
            _heldResumes.Count == 0 && (_deferred.Count == 0 || !CanBegin && !_interrupted)) return;
        _pumpPosted = true;
        try { _runtime.PostHostMessage(_actor, [(byte)Token.Pump]); }
        catch (InvalidOperationException) { _pumpPosted = false; }
    }

    private void Pump(ActorContext context)
    {
        _pumpPosted = false;
        if (_ended || _holder is not null) return;
        if (_heldResumes.TryDequeue(out var held)) Run(context, held.Scheduler, held.Task);
        else if (_interrupted) while (_deferred.TryDequeue(out var unread)) Drop(unread.Payload);
        else if (CanBegin && _deferred.TryDequeue(out var next)) Begin(context, next.Sequence, next.Payload);
        SchedulePump();
    }

    private void Settle(int receives)
    {
        lock (_gate)
        {
            _outstanding -= receives;
            if (_stopping && _outstanding == 0) PostStopLocked();
        }
        _quiescence.Release(receives);
    }

    // The failed message and every suspended receive of this incarnation end.
    // Messages that never started stay queued for the next one. After a throw or
    // raise the suspended receives run their cleanup first; after a panic none does.
    private void Fail(ActorContext context, Frame failed, Exception failure)
    {
        UndoTurn(context);
        if (_recovering is not null)
        {
            // A panic ends the other cleanup too.
            _report("cleanup after cancellation failed: " + failure.Message);
            Recovered(context);
            return;
        }
        _version?.Tally?.Fail();
        if (_durable)
        {
            lock (_gate)
            {
                _result?.TrySetException(failure);
                _result = null;
            }
            End(context);
            return;
        }
        Interlocked.Increment(ref _faults);
        long now = System.Diagnostics.Stopwatch.GetTimestamp();
        while (_failures.TryPeek(out long oldest) && now - oldest > RestartWindow) _failures.Dequeue();
        _failures.Enqueue(now);
        if (_failures.Count > MaximumRestarts || _interrupted) _failure = failure;
        _recovering = failure;
        ++_recoveries;
        failed.Retired = true;
        if (_holder == failed) _holder = null;
        // It is settled with the restart, so the program does not end before that.
        _live.Remove(failed);
        if (_live.Count == 0 || SourceCleanup.IsPanic(failure)) { Recovered(context); return; }
        LimitRecovery(_recoveries);
        _ending.Cancel();
        SchedulePump();
    }

    private void LimitRecovery(long recovery)
    {
        var limit = _recoveryLimit = new();
        byte[] bytes = new byte[9];
        bytes[0] = (byte)Token.Limit;
        BinaryPrimitives.WriteInt64LittleEndian(bytes.AsSpan(1), recovery);
        _ = Task.Delay(SourceHttpEnvironment.CleanupTime, limit.Token).ContinueWith(_ =>
        {
            try { _runtime.PostHostMessage(_actor, bytes); }
            catch (InvalidOperationException) { }
        }, CancellationToken.None, TaskContinuationOptions.OnlyOnRanToCompletion, TaskScheduler.Default);
    }

    // What is left of the failed incarnation goes, and the next one starts.
    private void Recovered(ActorContext context)
    {
        Exception failure = _recovering!;
        _recovering = null;
        int abandoned = _live.Count + 1;
        foreach (Frame frame in _live) frame.Retired = true;
        lock (_gate)
            foreach (long resume in _resumes.Keys.ToArray())
                if (_resumes[resume].Scheduler.Retired) _resumes.Remove(resume);
        _live.Clear();
        _heldResumes.Clear();
        _holder = null;
        _tasks = 0;
        _recoveryLimit?.Cancel();
        _recoveryLimit = null;
        StopCleaning();
        if (_failure is not null)
        {
            _report("actor " + _name + " ended after a failure: " + failure.Message);
            End(context);
            return;
        }
        lock (_gate)
            if (!_interrupted && _ending.IsCancellationRequested) _ending = new();
        // The program ends meanwhile: tear_down runs on the state as it is.
        if (_interrupted) { Settle(abandoned); SchedulePump(); return; }
        _report("actor " + _name + " restarted after a failure: " + failure.Message);
        SourceActorState? state = _behavior!.State;
        ReleaseFrames(context);
        _stored = state?.ExportCommitted(context);
        state?.Release(context);
        _behavior = null;
        _restarted = true;
        Settle(abandoned);
        Start(context);
    }

    private void End(ActorContext context)
    {
        DiscardOutbox();
        int abandoned;
        lock (_gate)
        {
            if (_ended) return;
            _ended = _stopping = true;
            if (_interrupted) _unhandled += _queued;
            abandoned = _outstanding;
            _outstanding = _queued = _queuedInts = _queuedBools = 0;
            FreeObjectsLocked();
            _resumes.Clear();
            EndUpgradeLocked();
        }
        foreach (var (_, message) in _deferred) (message as SourceQueuedMessage)?.Free();
        _deferred.Clear();
        _heldResumes.Clear();
        foreach (Frame frame in _live) frame.Retired = true;
        _live.Clear();
        _ending.Cancel();
        StopCleaning();
        _quiet.TrySetResult();
        _quiescence.Release(abandoned);
        _runtime.Stop(context.Self);
    }

    private void EndUpgradeLocked()
    {
        _upgrade?.Done.TrySetResult(new(SourceActorUpgradeOutcome.ActorEnded, _generation, []));
        _upgrade = null;
    }

    private async Task ObserveRetirementAsync(Task retirement)
    {
        Exception? fault = null;
        try { await retirement; }
        catch (Exception error) { fault = error; }
        int abandoned;
        lock (_gate)
        {
            if (_interrupted) _unhandled += _queued;
            abandoned = _outstanding;
            _outstanding = _queued = _queuedInts = _queuedBools = 0;
            _ended = _stopping = true;
            FreeObjectsLocked();
            EndUpgradeLocked();
            _result?.TrySetException(fault ?? new InvalidOperationException("Actor " + _name + " ended"));
            _result = null;
        }
        if (abandoned != 0) _quiescence.Release(abandoned);
        _quiet.TrySetResult();
        DiscardOutbox();
        fault ??= _failure;
        _onEnd?.Invoke(this);
        _ready.TrySetException(fault ?? new InvalidOperationException("Actor " + _name + " ended before it was ready"));
        _ = _ready.Task.Exception;
        if (fault is null) _done.TrySetResult();
        else
        {
            _done.TrySetException(new SourceActorFailureException("actor " + _name + " failed: " + fault.Message, fault));
            _ = _done.Task.Exception;
        }
        _behavior = null;
    }

    // Called where generated code waits for output the source did not await.
    internal static void HoldCurrentTurn(Task output, Action continuation)
    {
        if (Frame.Active is { } frame) frame.HoldUntil(output, continuation);
        else output.GetAwaiter().UnsafeOnCompleted(continuation);
    }

    // A throw, a cancellation or another actor's failure appears after the
    // await. A panic belongs to the step that was running, which it undoes.
    internal static void CommitStep(Task done)
    {
        if (TaskScheduler.Current is not Frame frame || !frame.Running) return;
        if (done.IsFaulted && done.Exception!.InnerException is not (GuestThrowSignal or OperationCanceledException or
            SourceActorFailureException)) return;
        frame.Owner.CommitTurn();
    }

    /// <summary>What goes on after output. Nothing else of a frame runs while the frame holds the turn for it.</summary>
    private sealed class OutputSegment(Action continuation) : Task(continuation);

    /// <summary>One live receive or lifecycle hook. C# captures this scheduler
    /// at each await, so a timer or I/O completion can only post a resumption
    /// to the mailbox.</summary>
    private sealed class Frame(SourceMailActorRef owner, SourceLocalActorContext context,
        Action<ActorContext>? completed) : TaskScheduler
    {
        [ThreadStatic] private static Frame? s_running;
        internal Action<ActorContext>? Completed { get; } = completed;
        internal Task Entry { get; set; } = null!;
        internal Task? Body { get; set; }
        internal SourceMailActorRef Owner => owner;
        /// <summary>Cancelled when this receive shall end. Later ones may go on.</summary>
        internal CancellationToken Ending { get; } = owner._ending.Token;
        internal long Identity { get; set; }
        /// <summary>Its cleanups that run because it failed.</summary>
        internal int Failing { get; set; }
        /// <summary>It was cancelled so that its actor can change its code.</summary>
        internal bool Cut { get; set; }
        // One that cleans up after a failure of its own ends by itself, as a failure.
        internal bool CanBeCut => Failing == 0 && !Ending.IsCancellationRequested;
        internal bool Retired { get; set; }

        internal static Frame? Active => s_running;
        internal ActorContext Turn => context.Actor;
        internal bool Running => s_running == this;
        internal void Hold() { if (s_running == this) owner._holder = this; }

        /// <summary>Set when something in this receive panicked.</summary>
        internal Exception? Panic { get; set; }

        internal void HoldUntil(Task output, Action continuation)
        {
            Hold();
            var resume = new OutputSegment(continuation);
            output.ConfigureAwait(false).GetAwaiter().UnsafeOnCompleted(() =>
            {
                // A function that printed has returned to the one that called it, in the same turn.
                if (s_running == this) resume.RunSynchronously(this);
                else resume.Start(this);
            });
        }

        internal void InTurn(ActorContext turn, Action<SourceMail> action)
        {
            if (context is not SourceMail mail) return;
            Frame? prior = s_running;
            s_running = this;
            context.Actor = turn;
            try { action(mail); }
            finally { s_running = prior; }
        }

        internal void RunTurn(ActorContext turn, Task segment)
        {
            Frame? prior = s_running;
            s_running = this;
            context.Actor = turn;
            try
            {
                if (segment == Entry) segment.RunSynchronously(this);
                else if (!TryExecuteTask(segment)) throw new InvalidOperationException("Actor segment already ran");
            }
            finally { s_running = prior; }
        }

        protected override void QueueTask(Task task)
        {
            lock (owner._gate)
            {
                // An ended incarnation never runs its suspended segments.
                if (owner._ended) return;
                long id = owner._nextResume++;
                byte[] bytes = new byte[9];
                bytes[0] = (byte)Token.Resume;
                BinaryPrimitives.WriteInt64LittleEndian(bytes.AsSpan(1), id);
                owner._resumes.Add(id, (this, task));
                try { owner._runtime.PostHostMessage(owner._actor, bytes); }
                catch { owner._resumes.Remove(id); throw; }
            }
        }

        protected override bool TryExecuteTaskInline(Task task, bool taskWasPreviouslyQueued) =>
            !taskWasPreviouslyQueued && s_running == this && TryExecuteTask(task);
        protected override IEnumerable<Task>? GetScheduledTasks() => null;
    }
}

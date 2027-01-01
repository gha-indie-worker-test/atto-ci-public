using System.Runtime.InteropServices;

namespace Ores.Net.Runtime.EventSourcing;

/// <summary>
/// What a compiled event-sourced actor consists of. oresnet writes the C# that creates it, and
/// it lives as long as the process.
/// </summary>
public unsafe class EventSourcedProgramV1
{
    /// <summary><c>Program</c> in EventSourcedActorV1.hpp of atto-source.llvm.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private struct Layout
    {
        public long Version;
        public nint Namespace, ActorType, StateType, CommandType, EventType, EffectType, ReplayRules;
        public nint Initial, Decide, ApplyEvent, Effects;
    }

    private readonly Layout* _layout;
    internal nint Address => (nint)_layout;

    /// <param name="texts">The namespace, the actor and its state field, and the state, command, event and effect types.</param>
    /// <param name="replayRules">The digest of everything that replay depends on.</param>
    /// <param name="functions">Native functions: initial, decide, apply_event and effects.</param>
    public EventSourcedProgramV1(
        (string Namespace, string ActorType, string State, string Command, string Event, string? Effect) texts,
        ReadOnlySpan<byte> replayRules, (nint Initial, nint Decide, nint ApplyEvent, nint Effects) functions)
    {
        ArgumentOutOfRangeException.ThrowIfNotEqual(replayRules.Length, 32);
        StateType = texts.State;
        CommandType = texts.Command;
        EventType = texts.Event;
        EffectType = texts.Effect;
        _layout = (Layout*)NativeMemory.Alloc((nuint)sizeof(Layout));
        *_layout = new Layout
        {
            Version = 2,
            Namespace = Constant(texts.Namespace), ActorType = Constant(texts.ActorType), StateType = Constant(texts.State),
            CommandType = Constant(texts.Command), EventType = Constant(texts.Event), EffectType = Constant(texts.Effect),
            ReplayRules = Constant(replayRules),
            Initial = functions.Initial, Decide = functions.Decide, ApplyEvent = functions.ApplyEvent, Effects = functions.Effects,
        };
    }

    /// <summary>The types as they are stored, such as <c>record\nbalance:int,owner:string\n</c>.</summary>
    public string StateType { get; }
    public string CommandType { get; }
    public string EventType { get; }
    public string? EffectType { get; }

    private static nint Constant(string? text) => text is null ? 0 : Constant(EventSourcedNativeV1.Utf8.GetBytes(text));
    private static nint Constant(ReadOnlySpan<byte> bytes)
    {
        var copy = (byte*)NativeMemory.Alloc((nuint)bytes.Length + 1);
        bytes.CopyTo(new Span<byte>(copy, bytes.Length));
        copy[bytes.Length] = 0;
        return (nint)copy;
    }
}

/// <summary>Why a store or an actor did not open, such as <c>NOT_A_JOURNAL</c>.</summary>
public sealed class EventSourcedExceptionV1(string code) : Exception("event-sourced actor: " + code)
{
    public string Code { get; } = code;
}

/// <summary>
/// A journal in one SQLite file on a local disk. Its actors can work on different threads, but
/// they wait for each other.
/// </summary>
public sealed class EventSourcedStoreV1 : IDisposable
{
    internal EventSourcedNativeV1.Store Handle { get; }

    /// <param name="path">An absolute path. The file is created if it does not exist.</param>
    /// <param name="tenant">Only actors of this tenant can be opened here.</param>
    /// <exception cref="EventSourcedExceptionV1">The file cannot be used.</exception>
    public unsafe EventSourcedStoreV1(string path, string tenant)
    {
        ArgumentNullException.ThrowIfNull(path);
        ArgumentNullException.ThrowIfNull(tenant);
        var error = stackalloc byte[64];
        byte[] file = EventSourcedNativeV1.Utf8.GetBytes(path), name = EventSourcedNativeV1.Utf8.GetBytes(tenant);
        fixed (byte* fileStart = file, nameStart = name)
            Handle = EventSourcedNativeV1.OpenStore(new(fileStart, file.Length), new(nameStart, name.Length), error);
        if (Handle.IsInvalid) throw new EventSourcedExceptionV1(Marshal.PtrToStringUTF8((nint)error)!);
    }

    /// <summary>The file closes when the last actor of this store is closed too.</summary>
    public void Dispose() => Handle.Dispose();
}

public enum EventSourcedStatusV1
{
    Committed,
    /// <summary>The actor said no. This answer is stored, so the same operation ID always gets it.</summary>
    Refused,
    /// <summary>The operation ID belongs to a different command.</summary>
    Conflict,
    /// <summary>The command is invalid, or the actor's code failed on it. Nothing is stored.</summary>
    Fault,
    /// <summary>Another owner has the actor.</summary>
    Stale,
    /// <summary>The command is stored or not. Open the actor again and retry to find out.</summary>
    OutcomeUnknown,
    Unavailable,
}

/// <param name="Version">The version after the command, if it is stored.</param>
/// <param name="Duplicate">This command was stored before. Then there is no state.</param>
/// <param name="State">The encoded state after the command.</param>
/// <param name="Detail">The reason of a refusal, or a code for what went wrong.</param>
public sealed record EventSourcedReplyV1(EventSourcedStatusV1 Status, long Version, bool Duplicate, byte[]? State, string Detail);

/// <summary>Something to send. It is on disk already.</summary>
/// <param name="Id">The same each time the effect is sent, and different for every other effect.</param>
/// <param name="Type">The stored text of its type.</param>
public record EventSourcedEffectV1(string Id, string Operation, long Position, string Type, byte[] Encoded);

/// <summary>
/// The only owner of one event-sourced durable actor. Every method blocks until the data is on
/// disk, so call it from a thread that may wait. It starts no thread.
///
/// <para>To retry a command, send it again with the same operation ID. It is stored once.</para>
///
/// <para>Commands, states and effects are bytes here. The actor's own C# types are in
/// <see cref="EventSourcedActorV1{TState, TCommand}"/>.</para>
/// </summary>
public unsafe class EventSourcedActorV1 : IDisposable
{
    private readonly Lock _lock = new();
    private readonly EventSourcedNativeV1.Actor _actor;

    /// <summary>Takes the actor from its last owner and recovers its state.</summary>
    /// <exception cref="EventSourcedExceptionV1">It cannot start, for example because its data is damaged.</exception>
    public EventSourcedActorV1(EventSourcedStoreV1 store, EventSourcedProgramV1 program, string key)
    {
        ArgumentNullException.ThrowIfNull(store);
        ArgumentNullException.ThrowIfNull(program);
        ArgumentNullException.ThrowIfNull(key);
        var error = stackalloc byte[64];
        var name = EventSourcedNativeV1.Utf8.GetBytes(key);
        fixed (byte* start = name) _actor = EventSourcedNativeV1.NewActor(store.Handle, program.Address, new(start, name.Length), error);
        if (_actor.IsInvalid) throw new EventSourcedExceptionV1(Marshal.PtrToStringUTF8((nint)error)!);
        _actor.Keep(store.Handle);
        var opened = Finish(EventSourcedNativeV1.Open(_actor));
        if (opened.Status == EventSourcedStatusV1.Committed) return;
        Dispose();
        throw new EventSourcedExceptionV1(opened.Detail);
    }

    public long Version => Now().Version;
    public byte[] EncodedState
    {
        get { lock (_lock) return Now().State.ToArray(); }
    }
    /// <summary>How many stored events the start read.</summary>
    public long Replayed => Now().Replayed;
    /// <summary>Counts the owners of this actor.</summary>
    public long Epoch => Now().Epoch;

    /// <param name="operation">Names this command, with at most 128 printable ASCII characters.</param>
    /// <param name="command">The encoded command.</param>
    public EventSourcedReplyV1 SubmitEncoded(string operation, ReadOnlySpan<byte> command)
    {
        ArgumentNullException.ThrowIfNull(operation);
        var name = EventSourcedNativeV1.Utf8.GetBytes(operation);
        lock (_lock)
            fixed (byte* start = name, value = command)
                return Finish(EventSourcedNativeV1.Submit(_actor, new(start, name.Length), new(value, command.Length)));
    }

    /// <summary>
    /// The effects to send since the last call, oldest first. After a start, these are the ones
    /// that no receiver has confirmed. So a receiver can get an effect twice, with the same ID.
    /// </summary>
    public IReadOnlyList<EventSourcedEffectV1> TakeEncodedEffects()
    {
        lock (_lock)
        {
            var effects = new List<EventSourcedEffectV1>();
            while (EventSourcedNativeV1.TakeEffect(_actor, out var effect) != 0)
                effects.Add(new(effect.Id.ToString(), effect.Operation.ToString(), effect.Position, effect.Type.ToString(), effect.Value.ToArray()));
            return effects;
        }
    }

    /// <summary>Says that the receiver has stored an effect. Repeat it unless the reply is <c>Committed</c>.</summary>
    public EventSourcedReplyV1 Confirm(EventSourcedEffectV1 effect)
    {
        ArgumentNullException.ThrowIfNull(effect);
        var name = EventSourcedNativeV1.Utf8.GetBytes(effect.Operation);
        lock (_lock)
            fixed (byte* start = name)
                return Finish(EventSourcedNativeV1.Confirm(_actor, new(start, name.Length), effect.Position));
    }

    /// <summary>
    /// Saves the state, so that the next start reads no events. The actor also does this by
    /// itself every 100 events.
    /// </summary>
    public void Save()
    {
        lock (_lock) Finish(EventSourcedNativeV1.Save(_actor));
    }

    /// <summary>Lets the next owner start at once.</summary>
    public void Dispose()
    {
        lock (_lock)
        {
            if (_actor.IsClosed) return;
            Finish(EventSourcedNativeV1.Release(_actor));
            _actor.Dispose();
        }
    }

    private EventSourcedNativeV1.StateView Now()
    {
        lock (_lock)
        {
            EventSourcedNativeV1.StateOf(_actor, out var now);
            return now;
        }
    }

    private EventSourcedReplyV1 Finish(int more)
    {
        for (; more != 0; more = EventSourcedNativeV1.Next(_actor)) EventSourcedNativeV1.Work(_actor);
        EventSourcedNativeV1.Reply(_actor, out var reply);
        return new((EventSourcedStatusV1)reply.Status, reply.Version, reply.Duplicate != 0,
            reply.State.IsNull ? null : reply.State.ToArray(), reply.Detail.ToString());
    }
}

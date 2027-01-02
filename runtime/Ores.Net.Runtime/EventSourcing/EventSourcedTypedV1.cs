using System.Buffers;
using System.Buffers.Binary;
using System.Diagnostics.CodeAnalysis;

namespace Ores.Net.Runtime.EventSourcing;

public delegate void EventSourcedWriteV1<in T>(EventSourcedWriterV1 to, T value);
public delegate T EventSourcedReadV1<out T>(ref EventSourcedReaderV1 from);

/// <summary>
/// A type of an actor in C#, and its stored form: see "Event-sourced actor storage v2" in
/// atto-spec. oresnet writes the two functions.
/// </summary>
public sealed class EventSourcedTypeV1<T>(string text, EventSourcedWriteV1<T> write, EventSourcedReadV1<T> read)
{
    /// <summary>The type as it is stored, such as <c>record\nbalance:int,owner:string\n</c>.</summary>
    public string Text { get; } = text;

    /// <exception cref="ArgumentException">A string is null or not valid Unicode, or an enum has an unknown case.</exception>
    public byte[] Encode(T value)
    {
        var to = new EventSourcedWriterV1();
        write(to, value);
        return to.Written;
    }

    /// <exception cref="FormatException">The bytes are not exactly one value.</exception>
    public T Decode(ReadOnlySpan<byte> bytes)
    {
        var from = new EventSourcedReaderV1(bytes);
        var value = read(ref from);
        from.End();
        return value;
    }

    /// <summary>True for this type, and for an enum that had only the first cases of this one.</summary>
    public bool CanRead(string stored)
    {
        ArgumentNullException.ThrowIfNull(stored);
        return stored == Text || (stored.StartsWith("enum\n", StringComparison.Ordinal) && Text.StartsWith(stored, StringComparison.Ordinal));
    }
}

/// <summary>For the code that oresnet writes.</summary>
public sealed class EventSourcedWriterV1
{
    private readonly ArrayBufferWriter<byte> _bytes = new();

    internal byte[] Written => _bytes.WrittenSpan.ToArray();

    /// <param name="position">Counted from 1.</param>
    public void Case(int position)
    {
        BinaryPrimitives.WriteInt32BigEndian(_bytes.GetSpan(4), position);
        _bytes.Advance(4);
    }
    public void Int(long value)
    {
        BinaryPrimitives.WriteInt64BigEndian(_bytes.GetSpan(8), value);
        _bytes.Advance(8);
    }
    public void Bool(bool value) => _bytes.Write([value ? (byte)1 : (byte)0]);
    public void Text(string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        var text = EventSourcedNativeV1.Utf8.GetBytes(value);
        Case(text.Length);
        _bytes.Write(text);
    }
}

/// <summary>For the code that oresnet writes.</summary>
public ref struct EventSourcedReaderV1
{
    private ReadOnlySpan<byte> _rest;

    internal EventSourcedReaderV1(ReadOnlySpan<byte> bytes) => _rest = bytes;

    private ReadOnlySpan<byte> Take(int count)
    {
        if (count < 0 || count > _rest.Length) throw Corrupt();
        var taken = _rest[..count];
        _rest = _rest[count..];
        return taken;
    }
    public int Case() => BinaryPrimitives.ReadInt32BigEndian(Take(4));
    public long Int() => BinaryPrimitives.ReadInt64BigEndian(Take(8));
    public bool Bool() => Take(1)[0] switch { 0 => false, 1 => true, _ => throw Corrupt() };
    public string Text()
    {
        var text = Take(Case());
        try { return EventSourcedNativeV1.Utf8.GetString(text); }
        catch (ArgumentException) { throw Corrupt(); }
    }
    internal readonly void End()
    {
        if (!_rest.IsEmpty) throw Corrupt();
    }
    public static FormatException Corrupt() => new("event-sourced actor: these bytes are not a value of the type");
}

/// <summary>An actor that sends nothing.</summary>
public class EventSourcedProgramV1<TState, TCommand>(
    (string Namespace, string ActorType) names, EventSourcedTypeV1<TState> state, EventSourcedTypeV1<TCommand> command,
    string eventType, string? effectType, ReadOnlySpan<byte> replayRules, (nint Initial, nint Decide, nint ApplyEvent, nint Effects) functions)
    : EventSourcedProgramV1((names.Namespace, names.ActorType, state.Text, command.Text, eventType, effectType), replayRules, functions)
{
    public EventSourcedTypeV1<TState> State { get; } = state;
    public EventSourcedTypeV1<TCommand> Command { get; } = command;
}

/// <summary>An actor that <c>Publishes</c> effects.</summary>
public sealed class EventSourcedProgramV1<TState, TCommand, TEffect>(
    (string Namespace, string ActorType) names, EventSourcedTypeV1<TState> state, EventSourcedTypeV1<TCommand> command,
    string eventType, EventSourcedTypeV1<TEffect> effect, ReadOnlySpan<byte> replayRules, (nint Initial, nint Decide, nint ApplyEvent, nint Effects) functions)
    : EventSourcedProgramV1<TState, TCommand>(names, state, command, eventType, effect.Text, replayRules, functions)
{
    public EventSourcedTypeV1<TEffect> Effect { get; } = effect;
}

/// <param name="Version">The version after the command, if it is stored.</param>
/// <param name="Duplicate">This command was stored before. Then there is no state.</param>
/// <param name="State">The state after the command, if <paramref name="HasState"/>.</param>
/// <param name="Detail">The reason of a refusal, or a code for what went wrong.</param>
public sealed record EventSourcedReplyV1<TState>(
    EventSourcedStatusV1 Status, long Version, bool Duplicate,
    [property: MemberNotNullWhen(true, nameof(EventSourcedReplyV1<>.State))] bool HasState, TState? State, string Detail)
{
    internal EventSourcedReplyV1(EventSourcedReplyV1 reply, EventSourcedTypeV1<TState> type) : this(reply.Status, reply.Version, reply.Duplicate,
        reply.State is not null, reply.State is null ? default : type.Decode(reply.State), reply.Detail) { }
}

/// <summary>Something to send. It is on disk already.</summary>
public sealed record EventSourcedEffectV1<TEffect> : EventSourcedEffectV1
{
    private readonly EventSourcedTypeV1<TEffect> _type;

    internal EventSourcedEffectV1(EventSourcedEffectV1 stored, EventSourcedTypeV1<TEffect> type) : base(stored) => _type = type;

    /// <exception cref="EventSourcedExceptionV1">
    /// <c>EFFECT_TYPE_CHANGED</c>: an older version of the actor stored the effect, and its type was
    /// different. Use <see cref="EventSourcedEffectV1.Type"/> and <see cref="EventSourcedEffectV1.Encoded"/>.
    /// </exception>
    public TEffect Value => _type.CanRead(Type) ? _type.Decode(Encoded) : throw new EventSourcedExceptionV1("EFFECT_TYPE_CHANGED");
}

/// <summary>An <see cref="EventSourcedActorV1"/> with its own C# types. oresnet writes the program.</summary>
public class EventSourcedActorV1<TState, TCommand>(EventSourcedStoreV1 store, EventSourcedProgramV1<TState, TCommand> program, string key)
    : EventSourcedActorV1(store, program, key)
{
    public TState State => program.State.Decode(EncodedState);

    /// <inheritdoc cref="EventSourcedActorV1.SubmitEncoded"/>
    /// <param name="command">The command. Send an equal one to retry.</param>
    public EventSourcedReplyV1<TState> Submit(string operation, TCommand command) =>
        new(SubmitEncoded(operation, program.Command.Encode(command)), program.State);
}

/// <summary>An <see cref="EventSourcedActorV1"/> with its own C# types, which sends effects.</summary>
public sealed class EventSourcedActorV1<TState, TCommand, TEffect>(EventSourcedStoreV1 store, EventSourcedProgramV1<TState, TCommand, TEffect> program, string key)
    : EventSourcedActorV1<TState, TCommand>(store, program, key)
{
    /// <inheritdoc cref="EventSourcedActorV1.TakeEncodedEffects"/>
    public IReadOnlyList<EventSourcedEffectV1<TEffect>> TakeEffects() =>
        [.. TakeEncodedEffects().Select(effect => new EventSourcedEffectV1<TEffect>(effect, program.Effect))];
}

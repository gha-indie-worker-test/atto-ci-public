using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// One compiled version of an actor type that <see cref="AttoDurableKeyedActorsV1"/>
/// can run: an <see cref="ActorCodeGenerationV1"/>, or a general actor's
/// SourceActorVersion.
/// </summary>
public interface IAttoDurableCodeV1
{
    /// <exception cref="ArgumentException">It is not for this actor type, or its state cannot be saved.</exception>
    internal AttoDurableCodeV1 DurableCode(string actorType);
}

/// <summary>A place where keys of an <see cref="AttoDurableKeyedActorsV1"/> run.</summary>
public interface IAttoDurableNodeV1
{
    string Name { get; }
    internal AttoDurableNodeV1 DurableNode(string actorType);
}

/// <param name="Value">A long, a bool, a string, or what an <see cref="AttoDurableTypeV1"/> makes.</param>
internal readonly record struct AttoDurableFieldV1(string Name, object Value);

/// <summary>State as it was stored.</summary>
/// <param name="Descriptor">The fields of its schema, from the store. Null for state that was saved
/// before the store had that; its bytes then say what the fields are, if none is an enum or an array.</param>
internal sealed record AttoDurableSavedV1(string Schema, byte[] Bytes, string? Descriptor)
{
    internal const string Undescribed = "holds an enum or an array, and the store has no description of this state schema";

    /// <summary>Its fields as <c>name:type</c>, or why they cannot be known.</summary>
    /// <param name="code">If it has the same schema, it knows them.</param>
    internal (string Name, string Type)[] Fields(AttoDurableCodeV1 code)
    {
        var descriptor = Schema == code.Schema ? code.Descriptor : Descriptor;
        if (descriptor is null) return AttoDurableBytesV1.DecodeState(Bytes, null, []).Select(field => (field.Name, AttoDurableBytesV1.TypeOf(field.Value))).ToArray();
        if (AttoDurableCodeV1.SchemaOf(descriptor) != Schema) throw new InvalidOperationException("the stored description of the saved state is damaged");
        return descriptor.Split('|')[2..^1].Select(field => field.Split(':')).Select(parts => (parts[1], parts[2])).ToArray();
    }
}

internal abstract class AttoDurableCodeV1
{
    /// <summary>Identity of the state schema, the same for every backend: a hash of the field names, types and whether they are <c>let</c> or <c>val</c>.</summary>
    internal string Schema => _schema ??= SchemaOf(Descriptor);
    private string? _schema;
    /// <summary>What the hash is of.</summary>
    internal abstract string Descriptor { get; }
    /// <summary>The enum and array types that this version knows, by name.</summary>
    internal virtual IReadOnlyDictionary<string, AttoDurableTypeV1> Types => NoTypes;
    private static readonly Dictionary<string, AttoDurableTypeV1> NoTypes = [];
    internal abstract bool SameAs(AttoDurableCodeV1 other);
    /// <summary>Why another version cannot receive this one's messages, or null.</summary>
    internal abstract string? MessageProblem(AttoDurableCodeV1 to);
    /// <summary>Why a shard cannot go from this version to another, or null.</summary>
    internal abstract string? SwitchProblem(AttoDurableCodeV1 to);
    /// <summary>Why this version cannot receive a message, or null.</summary>
    internal abstract string? MailProblem(object mail);
    /// <summary>Why it cannot continue saved state, or null.</summary>
    /// <param name="versions">Those whose <c>downgrade to</c> block may be used.</param>
    /// <exception cref="InvalidOperationException">The state is not readable.</exception>
    internal abstract string? StateProblem(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions);

    /// <summary>The values of state that <see cref="StateProblem"/> has no objection to.</summary>
    internal AttoDurableFieldV1[] Read(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions) =>
        AttoDurableBytesV1.DecodeState(saved.Bytes, saved.Fields(this), [this, .. versions.Where(version => version.Schema == saved.Schema)]);

    internal static string SchemaOf(string descriptor) =>
        "state:" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(descriptor)));
}

/// <summary>
/// Runs the actors of one version. An actor is an object of the node's own. The
/// table calls it for one message at a time per actor.
/// </summary>
internal abstract class AttoDurableNodeV1
{
    internal abstract AttoDurableCodeV1 Code { get; }
    /// <summary>Whether an actor may wait. If not, every task here is complete when it is returned.</summary>
    internal virtual bool Waits => false;
    /// <summary>The first state of a new key. Called under a shard's lock, so it must not run the actor on this thread.</summary>
    internal abstract ValueTask<AttoDurableFieldV1[]> Initial();
    /// <summary>An actor with this state, converted if another version saved it.</summary>
    internal abstract ValueTask<object> Start(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions);
    /// <summary>Complete when the receive has ended, faulted if it failed.</summary>
    internal abstract ValueTask<(AttoDurableFieldV1[] State, IReadOnlyList<object> Outputs)> Run(object actor, object mail);
    internal abstract ValueTask<AttoDurableFieldV1[]> Snapshot(object actor);
    /// <summary>The result of the message that it runs is no longer wanted. Run may end early.</summary>
    internal virtual void Abandon(object actor) { }
    internal abstract void Retire(object actor, bool faulted);
}

/// <summary>The bytes of messages and state. They are those of Java's AttoDurableKeyedActorsV1 and SourceActorCheckpointCodecV1.</summary>
internal static class AttoDurableBytesV1
{
    /// <summary>It refuses text that UTF-8 cannot hold, instead of changing it.</summary>
    private static readonly UTF8Encoding Utf8 = new(false, true);

    internal static string TypeOf(object value) => value switch {
        long => "int", bool => "bool", string => "String", double => "double",
        _ => throw new ArgumentException("not a value that can be saved: " + value.GetType())
    };

    /// <summary>A type letter, then the value: 8 bytes, big-endian, or UTF-8 text.</summary>
    internal static byte[] EncodeMail(object value)
    {
        if (value is string text) return [(byte)'S', .. Utf8.GetBytes(text)];
        if (value is bool flag) return [(byte)'B', flag ? (byte)1 : (byte)0];
        var bytes = new byte[9];
        switch (value) {
            case long number:
                bytes[0] = (byte)'I';
                BinaryPrimitives.WriteInt64BigEndian(bytes.AsSpan(1), number);
                return bytes;
            case double number:
                bytes[0] = (byte)'D';
                BinaryPrimitives.WriteDoubleBigEndian(bytes.AsSpan(1), number);
                return bytes;
            default: throw new ArgumentException("not a message that can be saved: " + value.GetType());
        }
    }

    internal static object DecodeMail(byte[] bytes)
    {
        try {
            switch (bytes) {
                case [(byte)'I', ..] when bytes.Length == 9: return BinaryPrimitives.ReadInt64BigEndian(bytes.AsSpan(1));
                case [(byte)'D', ..] when bytes.Length == 9: return BinaryPrimitives.ReadDoubleBigEndian(bytes.AsSpan(1));
                case [(byte)'B', <= 1 and var flag]: return flag == 1;
                case [(byte)'S', ..]: return Utf8.GetString(bytes.AsSpan(1));
            }
        }
        catch (ArgumentException) { } // not UTF-8
        throw new InvalidOperationException("the stored message is not readable");
    }

    internal static string Describe(string actorType, (string Name, string Type)[] fields) =>
        $"atto.actor.state.v1|{actorType}|" + string.Concat(fields.Select((field, i) => $"{i}:{field.Name}:{field.Type}:mut|"));

    internal static byte[] EncodeState(AttoDurableFieldV1[] state)
    {
        using var bytes = new MemoryStream();
        Span<byte> word = stackalloc byte[8];
        bytes.Write("ATTOAS01"u8);
        BinaryPrimitives.WriteInt32BigEndian(word, state.Length);
        bytes.Write(word[..4]);
        foreach (var (fieldName, value) in state) {
            var name = Utf8.GetBytes(fieldName);
            BinaryPrimitives.WriteUInt16BigEndian(word, checked((ushort)name.Length));
            bytes.Write(word[..2]);
            bytes.Write(name);
            WriteValue(bytes, fieldName, value);
        }
        return bytes.ToArray();
    }

    private static void WriteValue(MemoryStream bytes, string fieldName, object value)
    {
        Span<byte> word = stackalloc byte[8];
        switch (value) {
            case long number:
                bytes.WriteByte(1);
                BinaryPrimitives.WriteInt64BigEndian(word, number);
                bytes.Write(word);
                break;
            case bool flag:
                bytes.WriteByte(2);
                bytes.WriteByte(flag ? (byte)1 : (byte)0);
                break;
            case string text:
                bytes.WriteByte(3);
                WriteText(bytes, fieldName, text);
                break;
            case double number:
                bytes.WriteByte(8);
                BinaryPrimitives.WriteInt64BigEndian(word, BitConverter.DoubleToInt64Bits(number));
                bytes.Write(word);
                break;
            case AttoDurableEnumV1 one:
                var name = Utf8.GetBytes(one.Type.Cases[one.Case].Name);
                bytes.WriteByte(4);
                BinaryPrimitives.WriteUInt16BigEndian(word, checked((ushort)name.Length));
                bytes.Write(word[..2]);
                bytes.Write(name);
                foreach (var i in one.Type.Cases[one.Case].Saved) WriteValue(bytes, fieldName, one.Parts[i]);
                break;
            case AttoDurableArrayV1 array: array.Type.Write(bytes, array, MaxStateBytes); break;
            default: throw new InvalidOperationException($"field {fieldName} cannot be saved");
        }
        if (bytes.Length > MaxStateBytes) throw TooLarge();
    }

    /// <summary>The length in 4 bytes, then the text as UTF-8.</summary>
    internal static void WriteText(MemoryStream bytes, string fieldName, string text)
    {
        byte[] utf8;
        try { utf8 = Utf8.GetBytes(text); }
        catch (ArgumentException) { throw new InvalidOperationException($"field {fieldName} holds half of a character and cannot be saved"); }
        Span<byte> length = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(length, utf8.Length);
        bytes.Write(length);
        bytes.Write(utf8);
    }

    internal static string ReadText(ref ReadOnlySpan<byte> rest)
    {
        var size = BinaryPrimitives.ReadInt32BigEndian(rest);
        var text = Utf8.GetString(rest.Slice(4, size));
        rest = rest[(4 + size)..];
        return text;
    }

    internal static InvalidOperationException TooLarge() => new("the actor's state is larger than 1 MiB");

    /// <summary>Java's limit. It refuses to read more.</summary>
    private const int MaxStateBytes = 1_048_576;

    /// <summary>The fields of any version's state. Accepts exactly what <see cref="EncodeState"/> writes.</summary>
    /// <param name="types">Each field and its type, or null if the bytes must do: they do not say what the cases of an enum or the fields of a row are.</param>
    /// <param name="versions">Those that know the enums and arrays.</param>
    internal static AttoDurableFieldV1[] DecodeState(byte[] bytes, (string Name, string Type)[]? types, IReadOnlyList<AttoDurableCodeV1> versions)
    {
        var fields = new List<AttoDurableFieldV1>();
        try {
            for (ReadOnlySpan<byte> rest = bytes.AsSpan(12); !rest.IsEmpty;) {
                var end = 2 + BinaryPrimitives.ReadUInt16BigEndian(rest);
                var name = Utf8.GetString(rest[2..end]);
                rest = rest[end..];
                var type = types is null ? null : fields.Count < types.Length && types[fields.Count].Name == name ? types[fields.Count].Type
                    : throw new InvalidOperationException("the saved state does not have the fields of its description");
                var known = type is null ? null : versions.Select(version => version.Types.GetValueOrDefault(type)).FirstOrDefault(one => one is not null);
                fields.Add(new(name, ReadValue(ref rest, name, type, known)));
            }
            var read = fields.ToArray();
            if (read.Length == (types?.Length ?? read.Length) && EncodeState(read).AsSpan().SequenceEqual(bytes)) return read;
        }
        catch (Exception failure) when (failure is ArgumentException or IndexOutOfRangeException) {
            throw new InvalidOperationException("the saved state is not readable", failure);
        }
        throw new InvalidOperationException("the saved state is not readable");
    }

    private static object ReadValue(ref ReadOnlySpan<byte> rest, string field, string? type, AttoDurableTypeV1? known)
    {
        int kind = rest[0], size;
        object value;
        rest = rest[1..];
        switch (kind) {
            case 1: (size, value) = (8, BinaryPrimitives.ReadInt64BigEndian(rest)); break;
            case 2: (size, value) = (1, rest[0] != 0); break;
            case 3: (size, value) = (0, ReadText(ref rest)); break;
            case 4 when known is AttoDurableEnumTypeV1 cases:
                var end = 2 + BinaryPrimitives.ReadUInt16BigEndian(rest);
                var name = Utf8.GetString(rest[2..end]);
                rest = rest[end..];
                var at = Array.FindIndex(cases.Cases, one => one.Name == name);
                if (at < 0) throw new InvalidOperationException($"field {field} of the saved state has a case that its enum does not have: {name}");
                var parts = new object[cases.Cases[at].Parts.Length];
                foreach (var i in cases.Cases[at].Saved) parts[i] = ReadValue(ref rest, field, cases.Cases[at].Parts[i].Type, cases.Cases[at].Parts[i].Enum);
                return new AttoDurableEnumV1(cases, at, parts);
            case 8: (size, value) = (8, BitConverter.Int64BitsToDouble(BinaryPrimitives.ReadInt64BigEndian(rest))); break;
            case 6 or 7 when known is AttoDurableArrayTypeV1 array && array.Inverted == (kind == 7): return array.Read(ref rest);
            case 4 or 6 or 7 when known is null: throw new InvalidOperationException($"field {field} of the saved state " + AttoDurableSavedV1.Undescribed);
            default: throw new InvalidOperationException($"field {field} of the saved state has a type that .NET actors do not support");
        }
        if (type is not null && type != TypeOf(value)) throw new InvalidOperationException($"field {field} of the saved state is not of type {type}");
        rest = rest[size..];
        return value;
    }
}

/// <summary>The code of an actor of ints, which an <see cref="OresVmHost"/> runs.</summary>
internal sealed class AttoDurableIntCodeV1 : AttoDurableCodeV1
{
    private readonly string _actorType;
    private readonly bool _takesMail;
    internal readonly ActorCodeGenerationV1 Code;
    internal readonly string[] FieldNames;
    internal override string Descriptor => Code.StateDescriptor;

    internal AttoDurableIntCodeV1(ActorCodeGenerationV1 code, string actorType)
    {
        var parts = code.StateDescriptor.Split('|');
        if (parts is not ["atto.actor.state.v1", var type, .., ""] || type != actorType || parts.Length - 3 != code.Fields.Length
            || ActorCodeRouteV1.LayoutIdentityOf(code.StateDescriptor, code.Fields) != code.LayoutIdentity)
            throw new ArgumentException("the code is not for actor type " + actorType, nameof(code));
        (Code, _actorType) = (code, actorType);
        FieldNames = parts[2..^1].Select(field => field.Split(':')[1]).ToArray();
        _takesMail = code.ProtocolCanonical.Contains("|on_message(int)", StringComparison.Ordinal);
    }

    internal bool TakesMail => _takesMail;

    internal override bool SameAs(AttoDurableCodeV1 other) => other is AttoDurableIntCodeV1 { Code: var b }
        && Code.ImageId == b.ImageId && Code.StateDescriptor == b.StateDescriptor && Code.LayoutIdentity == b.LayoutIdentity
        && Code.Fields.SequenceEqual(b.Fields);

    internal override string? MessageProblem(AttoDurableCodeV1 to) => to is not AttoDurableIntCodeV1 next ? "it is another kind of actor"
        : Code.ProtocolCanonical != next.Code.ProtocolCanonical ? "it receives other messages" : null;

    internal override string? SwitchProblem(AttoDurableCodeV1 to)
    {
        if (MessageProblem(to) is { } problem) return problem;
        var next = (AttoDurableIntCodeV1)to;
        return Code.ControlCanonical != next.Code.ControlCanonical ? "it has another contract with its supervisor"
            : next.Problem(Schema, Code.StateDescriptor, [this]);
    }

    internal override string? MailProblem(object mail) => mail is not long value ? "the message is not an int"
        : value == 0 || _takesMail ? null : "the message carries a value, and this version's messages carry none";

    internal override string? StateProblem(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions)
    {
        var fields = saved.Fields(this);
        return fields.FirstOrDefault(field => field.Type is not ("int" or "bool")) is { Name: { } other } wrong
            ? $"field {other} of the saved state is a {wrong.Type}, which this kind of actor does not support"
            : Problem(saved.Schema, AttoDurableBytesV1.Describe(_actorType, fields), versions);
    }

    private string? Problem(string savedSchema, string descriptor, IReadOnlyList<AttoDurableCodeV1> versions)
    {
        if (savedSchema == Schema)
            return FieldsOf(descriptor).SequenceEqual(FieldsOf(Code.StateDescriptor)) ? null
                : "the saved state does not have this actor's fields";
        if (ActorCodeRouteV1.BlockBetween(descriptor, DowngradesOf(savedSchema, versions), Code) is not null) return null;
        var refused = OresVmHost.ActorStateMigrationRefusalsV1(descriptor, Code.StateDescriptor, Code.ConstantInitialized);
        return refused is null ? "saved by another actor type" : refused.Count == 0 ? null
            : "saved by a version with another state schema: "
                + string.Join(", ", refused.Select(r => $"{r.Kind.ToString().ToLowerInvariant()} field {r.Field}"));

        // Saved bytes do not say whether a field is let or mut.
        static IEnumerable<string> FieldsOf(string descriptor) =>
            descriptor.Split('|')[2..^1].Select(field => string.Join(':', field.Split(':')[..3]));
    }

    internal static IReadOnlyList<ActorStateBlockV1>? DowngradesOf(string savedSchema, IReadOnlyList<AttoDurableCodeV1> versions) =>
        (versions.FirstOrDefault(version => version.Schema == savedSchema) as AttoDurableIntCodeV1)?.Code.DowngradesTo;

    internal AttoDurableFieldV1[] Fields(ReadOnlySpan<OresVmHost.ActorStateField> state)
    {
        var fields = new AttoDurableFieldV1[state.Length];
        for (var i = 0; i < state.Length; i++)
            fields[i] = new(FieldNames[i], state[i].Kind == Kind.Boolean ? state[i].BooleanDefault : state[i].Int64Default);
        return fields;
    }
}

/// <summary>Runs each message on the caller's thread.</summary>
internal sealed class AttoDurableIntNodeV1(AttoShardNodeV1 at, string actorType) : AttoDurableNodeV1
{
    private readonly AttoDurableIntCodeV1 _code = new(at.Code, actorType);
    private ulong _nextActorId = at.FirstActorId != 0 ? at.FirstActorId - 1 : throw new ArgumentException("actor ids start at 1", nameof(at));

    internal override AttoDurableCodeV1 Code => _code;
    internal override ValueTask<AttoDurableFieldV1[]> Initial() => new(_code.Fields(at.Code.Fields));

    internal override ValueTask<object> Start(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions)
    {
        var (schema, descriptor) = (saved.Schema, AttoDurableBytesV1.Describe(actorType, saved.Fields(_code)));
        var fields = _code.Read(saved, versions).Select(field => field.Value is bool flag
            ? new OresVmHost.ActorStateField(Kind.Boolean, BooleanDefault: flag) : new(Kind.Int64, Int64Default: (long)field.Value)).ToArray();
        var actor = at.Host.RegisterActor(at.Isolate, Interlocked.Increment(ref _nextActorId));
        try {
            at.Host.ConfigureNamedActorState(at.Isolate, actor, actorType, ActorCodeRouteV1.LayoutIdentityOf(descriptor, fields)!, fields);
            if (schema == _code.Schema) return new(actor);
            var status = ActorCodeRouteV1.ConvertState(
                at.Host, at.Isolate, actor, descriptor, AttoDurableIntCodeV1.DowngradesOf(schema, versions), at.Code);
            return status == OresVmHost.AttoActorStateUpgradeStatus.Ok ? new(actor)
                : throw new InvalidOperationException("saved by a version with another state schema: "
                    + (status == OresVmHost.AttoActorStateUpgradeStatus.Declined ? "the migration block failed" : "refused: " + status));
        }
        catch {
            Retire(actor, faulted: true);
            throw;
        }
    }

    internal override ValueTask<(AttoDurableFieldV1[] State, IReadOnlyList<object> Outputs)> Run(object actor, object mail)
    {
        var ticket = (OresVmHost.ActorTicket)actor;
        if (_code.TakesMail) at.Scheduler.Enqueue(at.Isolate, ticket, (long)mail);
        else at.Scheduler.Enqueue(at.Isolate, ticket);
        object reply = at.Scheduler.DispatchNext(at.Isolate, ticket, at.Code.LayoutIdentity, at.Code.Dispatch);
        return new((State(actor), [reply]));
    }

    internal override ValueTask<AttoDurableFieldV1[]> Snapshot(object actor) => new(State(actor));

    private AttoDurableFieldV1[] State(object actor)
    {
        var status = at.Host.SnapshotActorForHandoffV1(at.Isolate, (OresVmHost.ActorTicket)actor, at.Code.StateDescriptor, out var state);
        return status == OresVmHost.AttoActorStateUpgradeStatus.Ok ? _code.Fields(state)
            : throw new InvalidOperationException("the actor's state cannot be saved: " + status);
    }

    internal override void Retire(object actor, bool faulted)
    {
        try {
            if (faulted) at.Host.RetireFaultedActor(at.Isolate, (OresVmHost.ActorTicket)actor);
            else at.Host.RetireActor(at.Isolate, (OresVmHost.ActorTicket)actor);
        }
        catch (InvalidOperationException) {
            // The isolate has stopped, or a crashed actor still holds a resource; stopping the isolate frees it.
        }
    }
}

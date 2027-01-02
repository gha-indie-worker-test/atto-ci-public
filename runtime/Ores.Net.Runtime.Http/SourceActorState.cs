using System.Buffers.Binary;
using System.Runtime.InteropServices;

namespace Ores.Net.Runtime.Http;

/// <summary>Sealed source state whose scalar and String fields live in the
/// owning actor's private native arena. Every access is authenticated against
/// the physical turn that entered the guard. The first write of a turn keeps
/// an undo copy, so a failed turn restores the last committed values.</summary>
public abstract class SourceActorState
{
    private const int CellBytes = 16;
    private const long Initialized = 1, SecondBuffer = 2;
    private readonly int _count;
    private readonly ActorArenaHandle _cells, _undo;
    // Two reusable buffers per String field. The arena never compacts, so a
    // buffer is replaced only when a longer value needs a larger one.
    private readonly ActorArenaHandle?[] _text;
    private readonly bool[] _textWritten;
    private ActorContext? _turn;
    private bool _dirty, _released;
    private readonly SourceActorTargets?[] _targets;
    private readonly object?[]? _stored;
    // The elements of an array field are objects of the program, as in any
    // receive. The cell only says that the field has an array.
    private readonly SourceStateArray?[] _arrays, _committedArrays;

    /// <summary>The stored values of a failed incarnation are already in place.</summary>
    public bool Restarted { get; }

    // Set by a receive that may span several state guards in one turn.
    internal bool TurnScoped { get; set; }

    protected SourceActorState(SourceLocalActorContext context, int fields)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (fields is < 0 or > 256) throw new ArgumentOutOfRangeException(nameof(fields));
        _count = fields;
        _turn = context.Actor;
        _cells = _turn.AllocatePersistent(Math.Max(1, fields) * CellBytes);
        _undo = _turn.AllocatePersistent(Math.Max(1, fields) * CellBytes);
        _text = new ActorArenaHandle?[fields * 2];
        _textWritten = new bool[fields];
        _targets = new SourceActorTargets?[fields];
        _arrays = new SourceStateArray?[fields];
        _committedArrays = new SourceStateArray?[fields];
        _stored = context.Stored;
        Restarted = context.Restarted;
    }

    protected void EndConstruction()
    {
        Commit();
        ActorContext turn = Turn;
        _turn = null;
        if (_stored is not null) ImportCommitted(turn, _stored);
    }

    internal void Enter(ActorContext turn)
    {
        turn.ValidateActiveTurn();
        if (_released) throw new InvalidOperationException("Actor state belongs to a retired incarnation");
        if (_turn is not null) throw new InvalidOperationException("Nested actor state access");
        _turn = turn;
    }

    internal void Exit()
    {
        if (!TurnScoped) Commit();
        _turn = null;
    }

    internal void Commit()
    {
        if (!_dirty) return;
        _dirty = false;
        Array.Clear(_textWritten);
        for (int field = 0; field < _count; ++field)
        {
            SourceStateArray? now = _arrays[field], before = _committedArrays[field];
            if (!ReferenceEquals(now, before)) before?.Detach();
            _committedArrays[field] = now;
            now?.Commit();
        }
    }

    internal void Rollback(ActorContext turn)
    {
        if (!_dirty) return;
        Copy(turn, _undo, _cells);
        Array.Clear(_targets);
        for (int field = 0; field < _count; ++field)
        {
            SourceStateArray? now = _arrays[field], before = _committedArrays[field];
            if (!ReferenceEquals(now, before)) now?.Detach();
            _arrays[field] = before;
            before?.Rollback();
        }
        Commit();
    }

    public void RequireInitialized(SourceLocalActorContext context)
    {
        Enter(context.Actor);
        try { for (int field = 0; field < _count; ++field) _ = Cell(field); }
        finally { Exit(); }
    }

    protected long ReadInt(int field) => Cell(field).Value;
    protected bool ReadBool(int field) => Cell(field).Value != 0;
    protected void WriteBool(int field, bool value) => WriteInt(field, value ? 1 : 0);
    protected void WriteInt(int field, long value)
    {
        BeforeWrite();
        Store(field, value, Initialized);
    }

    protected SourceMailActorRef ReadActor(int field) => SourceHttpEnvironment.MailActor(Cell(field).Value);
    protected void WriteActor(int field, SourceMailActorRef value) => WriteInt(field, value.Id);

    // The list is stored as actor numbers. The decoded copy only saves the
    // lookups; it is immutable and dropped whenever the cells are restored.
    protected SourceActorTargets ReadTargets(int field) =>
        _targets[field] ??= SourceActorTargets.Decode(ReadText(field));
    protected void WriteTargets(int field, SourceActorTargets value)
    {
        WriteText(field, value.Encode());
        _targets[field] = value;
    }

    // Loops read the field for each element, so this does not go to the arena.
    protected SourceStateArray ReadArray(int field)
    {
        _ = Turn;
        return _arrays[field] ?? throw new InvalidOperationException("State read before initialization");
    }

    /// <summary>The state becomes the owner of <paramref name="value"/>. The array
    /// it replaces stays until the turn commits.</summary>
    protected void WriteArray(int field, SourceStateArray value)
    {
        ArgumentNullException.ThrowIfNull(value);
        value.Attach(this);
        WriteInt(field, 0);
        SourceStateArray? old = _arrays[field];
        if (!ReferenceEquals(old, _committedArrays[field])) old?.Detach();
        _arrays[field] = value;
    }

    internal void ChangingArray() => BeforeWrite();

    protected string ReadText(int field)
    {
        var (length, flags) = Cell(field);
        if (length == 0) return "";
        var chars = new char[checked((int)length / sizeof(char))];
        Turn.Read(_text[BufferIndex(field, flags)]!, 0, MemoryMarshal.AsBytes(chars.AsSpan()));
        return new string(chars);
    }

    protected void WriteText(int field, string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        BeforeWrite();
        long flags = RawFlags(field);
        if (!_textWritten[field])
        {
            // Preserve the committed buffer for rollback of this turn.
            flags ^= SecondBuffer;
            _textWritten[field] = true;
        }
        ReadOnlySpan<byte> bytes = MemoryMarshal.AsBytes(value.AsSpan());
        int buffer = BufferIndex(field, flags);
        if (bytes.Length != 0)
        {
            ActorArenaHandle? target = _text[buffer];
            if (target is null || target.Length < bytes.Length)
            {
                int capacity = (int)System.Numerics.BitOperations.RoundUpToPowerOf2((uint)Math.Max(32, bytes.Length));
                ActorArenaHandle replacement = Turn.AllocatePersistent(capacity);
                if (target is not null) Turn.ReleasePersistent(target);
                _text[buffer] = target = replacement;
            }
            Turn.Write(target, 0, bytes);
        }
        Store(field, bytes.Length, flags | Initialized);
    }

    /// <summary>Copies committed values out before the failed incarnation's
    /// arena is released. The copy lives only during the restart turn.</summary>
    internal object?[] ExportCommitted(ActorContext turn)
    {
        Rollback(turn);
        Enter(turn);
        try
        {
            var values = new object?[_count];
            for (int field = 0; field < _count; ++field)
                values[field] = _arrays[field] is not null ? StoreArray(field) : IsText(field) ? ReadText(field) : ReadInt(field);
            return values;
        }
        finally { Exit(); }
    }

    /// <summary>A null value leaves the field as the constructor set it.</summary>
    internal void ImportCommitted(ActorContext turn, object?[] values)
    {
        if (values.Length != _count) throw new InvalidOperationException("Actor state schema changed during restart");
        Enter(turn);
        try
        {
            for (int field = 0; field < _count; ++field)
                if (values[field] is string text) WriteText(field, text);
                else if (values[field] is long value) WriteInt(field, value);
                else if (values[field] is Array[] columns) LoadArray(field, columns);
            Commit();
        }
        finally { Exit(); }
    }

    // Releasing every allocation returns the whole arena, scrubbed.
    internal void Release(ActorContext turn)
    {
        if (_released) return;
        _released = true;
        for (int i = _text.Length - 1; i >= 0; --i)
            if (_text[i] is { } text) { turn.ReleasePersistent(text); _text[i] = null; }
        Array.Clear(_arrays);
        Array.Clear(_committedArrays);
        turn.ReleasePersistent(_undo);
        turn.ReleasePersistent(_cells);
    }

    protected abstract bool IsText(int field);

    /// <summary>The elements of an array field as numbers or text, one array per column.
    /// A new version of the program has array types of its own.</summary>
    protected virtual Array[] StoreArray(int field) => throw new InvalidOperationException("The field is no array");
    protected virtual void LoadArray(int field, Array[] columns) => throw new InvalidOperationException("The field is no array");

    private ActorContext Turn => _turn ??
        throw new InvalidOperationException("Actor state is accessible only inside its owning state guard");
    private static int BufferIndex(int field, long flags) => field * 2 + ((flags & SecondBuffer) != 0 ? 1 : 0);

    private void BeforeWrite()
    {
        if (_dirty) return;
        Copy(Turn, _cells, _undo);
        _dirty = true;
    }

    private static void Copy(ActorContext turn, ActorArenaHandle source, ActorArenaHandle target)
    {
        Span<byte> cells = stackalloc byte[source.Length];
        turn.Read(source, 0, cells);
        turn.Write(target, 0, cells);
    }

    private (long Value, long Flags) Cell(int field)
    {
        Span<byte> cell = stackalloc byte[CellBytes];
        Turn.Read(_cells, field * CellBytes, cell);
        long flags = BinaryPrimitives.ReadInt64LittleEndian(cell[8..]);
        if ((flags & Initialized) == 0) throw new InvalidOperationException("State read before initialization");
        return (BinaryPrimitives.ReadInt64LittleEndian(cell), flags);
    }

    private long RawFlags(int field)
    {
        Span<byte> flags = stackalloc byte[8];
        Turn.Read(_cells, field * CellBytes + 8, flags);
        return BinaryPrimitives.ReadInt64LittleEndian(flags);
    }

    private void Store(int field, long value, long flags)
    {
        Span<byte> cell = stackalloc byte[CellBytes];
        BinaryPrimitives.WriteInt64LittleEndian(cell, value);
        BinaryPrimitives.WriteInt64LittleEndian(cell[8..], flags);
        Turn.Write(_cells, field * CellBytes, cell);
    }
}

using System.Buffers.Binary;

namespace Ores.Net.Runtime;

/// <summary>
/// Restricted trusted-host two-i64 SoA owner. A private arena allocation and
/// exact physical turn authorize scalar operations; no raw pointer or view is
/// returned. Not a guest ABI or general source lowering.
/// </summary>
public sealed class ActorOwnedPairV1
{
    public const int MaximumRows = 256;
    private readonly ActorArena _arena;
    private readonly ActorArenaHandle _storage;
    private readonly string _nominal;
    private readonly int _capacity;
    private int _length;
    private ulong _generation = 1;
    private bool _closed;

    public ActorOwnedPairV1(ActorArena arena, ActorArenaTurn turn, string nominal, int capacity)
    {
        ArgumentNullException.ThrowIfNull(arena);
        ArgumentNullException.ThrowIfNull(turn);
        if (!Identifier(nominal)) throw new ArgumentException("Invalid pair nominal name", nameof(nominal));
        if (capacity is < 1 or > MaximumRows) throw new ArgumentOutOfRangeException(nameof(capacity));
        _arena = arena;
        _nominal = nominal;
        _capacity = capacity;
        _storage = arena.AllocatePersistent(turn, checked(capacity * 16), alignment: 8);
    }

    private static bool Identifier(string? name)
    {
        if (string.IsNullOrEmpty(name) || name.Length >= 64) return false;
        static bool Letter(char c) => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_';
        if (!Letter(name[0])) return false;
        foreach (char c in name.AsSpan(1))
            if (!Letter(c) && !(c is >= '0' and <= '9')) return false;
        return true;
    }

    // Only the admitted physical turn's carrier can access mutable owner
    // metadata. Retirement retains active-turn storage until quiescence.
    private void Validate(ActorArenaTurn turn)
    {
        _arena.Read(turn, _storage, 0, Span<byte>.Empty);
        if (_closed) throw new ObjectDisposedException(nameof(ActorOwnedPairV1));
    }

    private void RequireEpoch(ActorArenaTurn turn, ulong generation)
    {
        Validate(turn);
        if (generation != _generation) throw new InvalidOperationException("Stale owner generation");
    }

    public (int Length, ulong Generation) State(ActorArenaTurn turn)
    {
        Validate(turn);
        return (_length, _generation);
    }

    public void ValidateEmpty(ActorArenaTurn turn, ulong generation,
        string nominal, int capacity, string first, string second,
        bool firstMutable, bool secondMutable, bool exported)
    {
        RequireEpoch(turn, generation);
        if (_length != 0 || capacity != _capacity || nominal != _nominal ||
            first != "left" || second != "right" || !firstMutable || secondMutable || exported)
            throw new ArgumentException("Pair schema or initial state mismatch");
    }

    public ulong Append(ActorArenaTurn turn, ulong generation, int expectedRow, long left, long right)
    {
        RequireEpoch(turn, generation);
        if (expectedRow != _length || (uint)expectedRow >= (uint)_capacity)
            throw new ArgumentOutOfRangeException(nameof(expectedRow));
        ulong next = checked(_generation + 1);
        _arena.WriteDisjointI64Pair(turn, _storage, Offset(expectedRow, 0), left,
            Offset(expectedRow, 1), right);
        // No fallible operation remains after preflighted copies.
        _length = expectedRow + 1;
        _generation = next;
        return next;
    }

    private int Offset(int row, int field) => checked((field * _capacity + row) * 8);

    private int LiveOffset(int row, int field)
    {
        if ((uint)row >= (uint)_length) throw new ArgumentOutOfRangeException(nameof(row));
        if ((uint)field >= 2U) throw new ArgumentOutOfRangeException(nameof(field));
        return Offset(row, field);
    }

    public long Read(ActorArenaTurn turn, ulong generation, int row, int field)
    {
        RequireEpoch(turn, generation);
        Span<byte> bytes = stackalloc byte[8];
        _arena.Read(turn, _storage, LiveOffset(row, field), bytes);
        return BinaryPrimitives.ReadInt64LittleEndian(bytes);
    }

    public void Write(ActorArenaTurn turn, ulong generation, int row, int field, long value)
    {
        RequireEpoch(turn, generation);
        int offset = LiveOffset(row, field);
        if (field != 0) throw new InvalidOperationException("Immutable pair field");
        Span<byte> bytes = stackalloc byte[8];
        BinaryPrimitives.WriteInt64LittleEndian(bytes, value);
        _arena.Write(turn, _storage, offset, bytes);
    }

    public void Close(ActorArenaTurn turn, ulong generation)
    {
        RequireEpoch(turn, generation);
        _arena.ReleasePersistent(turn, _storage);
        _closed = true;
        _length = 0;
    }
}

using System.Buffers.Binary;

namespace Ores.Net.Runtime;

/// <summary>
/// The one heap of an <see cref="OresVmHost"/> actor incarnation (atto-spec
/// ch. 27 section 1): scalar state words in an <see cref="ActorSlabHeap"/>,
/// addressed by a 4-byte Offset32 word on 32-bit and 64-bit hosts alike.
///
/// Every state block has the same size, <see cref="BlockBytes"/>, so the old
/// and new layouts of a migration share one size class and therefore one slab
/// page: an upgrade never commits more memory than the actor already had.
///
/// Offset32 does not detect reuse of a freed word, so authority is the issued
/// <see cref="Block"/> object, compared by identity and killed on release; the
/// raw word never leaves this type.
///
/// The page is charged to the host and process budgets before it is allocated
/// and refunded once, after it is scrubbed and freed. Not thread-safe: every
/// call is made under the owning host's gate.
/// </summary>
internal sealed class AttoActorStateHeap
{
    internal const int WordBytes = sizeof(long);
    internal const int MaxWords = 16;
    internal const int BlockBytes = MaxWords * WordBytes;
    /// <summary>One slab page holds every block a scalar actor can own.</summary>
    internal const int HeapBytes = ActorSlabHeap.PageBytes;

    internal sealed class Block
    {
        internal Block(AttoActorStateHeap owner, uint word, int words)
        {
            Owner = owner; Word = word; Words = words;
        }
        internal AttoActorStateHeap Owner { get; }
        internal uint Word { get; }
        internal int Words { get; }
        internal bool Live { get; set; } = true;
    }

    private readonly ActorArenaBudget _budget;
    private ActorSlabHeap? _slab;
    private ActorArenaBudget.Reservation? _charge;
    private bool _retired;

    internal AttoActorStateHeap(ActorArenaBudget budget) => _budget = budget;

    /// <summary>
    /// Allocate a zeroed block. The first one opens the heap and charges the
    /// budget; any refusal throws <see cref="InvalidOperationException"/> and
    /// leaves nothing charged or allocated.
    /// </summary>
    internal Block Allocate(int words)
    {
        if (_retired) throw new InvalidOperationException("actor heap is retired");
        if (words is < 1 or > MaxWords)
            throw new InvalidOperationException("actor state requires 1 to 16 scalar fields");
        var opened = _slab is null;
        if (opened) {
            _charge = _budget.ReservePair(HeapBytes);
            try { _slab = new ActorSlabHeap(new ActorSlabHeapConfig(HeapBytes, HeapBytes)); }
            catch { Close(); throw; }
        }
        var status = _slab!.Allocate(BlockBytes, WordBytes, out var word);
        if (status != SlabStatus.Ok) {
            if (opened) Close();
            throw new InvalidOperationException($"actor heap allocation refused: {status}");
        }
        return new Block(this, word, words);
    }

    internal long Load(Block block, int index)
        => BinaryPrimitives.ReadInt64LittleEndian(WordAt(block, index));

    internal void Store(Block block, int index, long value)
        => BinaryPrimitives.WriteInt64LittleEndian(WordAt(block, index), value);

    /// <summary>Scrub and free the block; its capability never works again.</summary>
    internal void Release(Block block)
    {
        Check(block);
        var status = _slab!.Free(block.Word);
        if (status != SlabStatus.Ok)
            throw new InvalidOperationException($"actor heap release refused: {status}");
        block.Live = false;
    }

    /// <summary>Scrub, free and refund the whole heap. Idempotent.</summary>
    internal void Retire()
    {
        _retired = true;
        Close();
    }

    private void Close()
    {
        _slab?.Dispose();
        _slab = null;
        _charge?.AcknowledgeReclaim();
        _charge = null;
    }

    private void Check(Block block)
    {
        if (_slab is null || !ReferenceEquals(block.Owner, this) || !block.Live)
            throw new InvalidOperationException("stale or foreign actor heap block");
    }

    private Span<byte> WordAt(Block block, int index)
    {
        Check(block);
        if ((uint)index >= (uint)block.Words)
            throw new InvalidOperationException("actor state field is out of range");
        var status = _slab!.Bytes(block.Word, BlockBytes, out var bytes);
        if (status != SlabStatus.Ok)
            throw new InvalidOperationException($"actor heap access refused: {status}");
        return bytes.Slice(index * WordBytes, WordBytes);
    }
}

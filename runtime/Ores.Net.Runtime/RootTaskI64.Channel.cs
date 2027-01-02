using System.Runtime.ExceptionServices;

namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    public const int StepReadChannel = 3;
    public const int StepWriteChannel = 4;
    public const int StepJoinChannelProducer = 5;
    public const int StepBeginChannelRead = 15;
    public const int StepBeginChannelWrite = 16;
    public const int StepAwaitChannelRead = 17;
    public const int StepAwaitChannelWrite = 18;
    public const int StepBeginChannelSelect = 19;
    public const ulong SelectRead = 1, SelectWrite = 2, SelectDefault = 4,
        SelectReadValue = 8, SelectFirst = 16, SelectWriteFirst = 32;
    public const ulong SelectArmMask = SelectRead | SelectWrite | SelectDefault;
    public const int SelectReadSlot = MaxSuspensionSteps + 1;
    public const int SelectWriteSlot = MaxSuspensionSteps + 2;
    public const int SelectDefaultSlot = MaxSuspensionSteps + 3;
    public const int ChannelSenderPcBase = MaxSuspensionSteps + 1;
    public const int MaxChannelCapacity = 64;

    // Index -1 reports the verified capacity. Other PCs enter one of the two
    // statically linked frames. Slot zero carries sends and the final result.
    public delegate int ChannelProgram(int pc, long[] slots, out ulong operand);
    public sealed record ChannelReceipt(long Value, int ReadParks, int WriteParks,
        int JoinParks, int TimerParks, bool BothFramesRetired)
    {
        public int RendezvousTransfers { get; init; }
        public int PendingReadSubmissions { get; init; }
        public int PendingWriteSubmissions { get; init; }
        public int SelectWinners { get; init; }
        public int SelectLosers { get; init; }
    }

    // The pair's dispatch claim protects this channel across carrier handoffs.
    // Each frame can register at most MaxSuspensionSteps operations, and each
    // operation owns its payload.
    internal sealed class ChannelPair(int capacity)
    {
        internal readonly SelectableI64Channel? Pipe =
            capacity == 0 ? null : new SelectableI64Channel(capacity, 1);
        internal readonly ChannelTransfer[] Transfers = new ChannelTransfer[6 * MaxSuspensionSteps + 1];
        internal readonly List<int> Reads = new(2 * MaxSuspensionSteps);
        internal readonly List<int> Writes = new(2 * MaxSuspensionSteps);
        internal int Issued;
        internal bool Closed;
        internal Owner Sender = null!;
        internal Owner Receiver = null!;
        internal bool SenderRetired;
        internal long SenderValue;
        internal bool ReceiverRetired;
        internal Exception? FirstFailure;
        internal int RendezvousTransfers;
        internal int ReadParks;
        internal int WriteParks;
        internal int JoinParks;
        internal int PendingReadSubmissions;
        internal int PendingWriteSubmissions;
        internal int SelectWinners;
        internal int SelectLosers;
        internal bool PreferSelectWrite;
    }

    internal sealed class ChannelFrame(ChannelPair pair, ChannelProgram program, bool sending)
        : PairFrame(program, sending, extraSlots: 3)
    {
        internal readonly ChannelPair Pair = pair;
        internal int Waiting;
        internal int ReadSlot;
        internal int JoinSlot;
        internal bool JoinQueued;
        internal int[]? Receipts;

        internal void RequireReceiptsConsumed()
        {
            if (Receipts is not null && Array.Exists(Receipts, receipt => receipt != 0))
                throw new InvalidOperationException("Unobserved compiled channel receipt");
        }

        internal bool IsWaiting => (Waiting != 0 && Pair.Transfers[Waiting] is { Done: false, Queued: false }) ||
            (JoinSlot != 0 && !JoinQueued);
    }

    internal struct ChannelTransfer(Owner owner, bool read, bool blocking, long value)
    {
        internal Owner Owner { get; } = owner;
        internal bool Read { get; } = read;
        internal bool Blocking { get; } = blocking;
        internal long Value = value;
        internal bool Done;
        internal Exception? Failure;
        internal bool Queued;
        internal int Selection, ReadArm, WriteArm;
        internal long Projection;
        internal ulong SelectFlags;

        internal void Settle(long result = 0, Exception? failure = null)
        {
            Value = result;
            Failure = failure;
            Done = true;
        }

        internal void Publish(int id)
        {
            if (Queued || Owner.Channel!.Waiting != id) return;
            Queued = true;
            lock (Gate) EnqueueLocked(Owner);
        }
    }

    private static int RequireTarget(ChannelFrame frame, ulong operand)
    {
        if (operand == 0 || operand > MaxSuspensionSteps)
            throw new InvalidOperationException("Invalid compiled channel frame slot");
        return (int)operand;
    }

    private static int RequireReceipt(ulong operand)
    {
        if (operand == 0 || operand > MaxSuspensionSteps)
            throw new InvalidOperationException("Invalid compiled channel receipt");
        return (int)operand;
    }

    private static Exception ClosedChannelError(ChannelPair pair, bool read) =>
        pair.FirstFailure ?? new InvalidOperationException(read
            ? "Channel closed before a required read" : "Channel closed before a required write");

    private static bool TryCommitBuffered(ChannelPair pair, int id, bool publish = false)
    {
        if (pair.Pipe is not { } pipe) return false;
        ref var transfer = ref pair.Transfers[id];
        var queue = transfer.Read ? pair.Reads : pair.Writes;
        if (queue.Count == 0 || queue[0] != id) return false;

        if (transfer.Read)
        {
            var read = pipe.TryReadResult();
            if (read.Status == SelectableI64Channel.ReadStatus.WouldBlock) return false;
            queue.RemoveAt(0);
            CompleteChannelTransfer(pair, id, read.Value,
                read.Status == SelectableI64Channel.ReadStatus.Eof
                    ? ClosedChannelError(pair, true) : null, publish);
        }
        else
        {
            var write = pipe.TryWriteResult(transfer.Value);
            if (write == SelectableI64Channel.WriteStatus.WouldBlock) return false;
            queue.RemoveAt(0);
            CompleteChannelTransfer(pair, id, 0, write == SelectableI64Channel.WriteStatus.Closed
                ? ClosedChannelError(pair, false) : null, publish);
        }

        return true;
    }

    private static bool ProgressBuffered(ChannelPair pair, List<int> queue)
    {
        if (queue.Count == 0) return false;
        int id = queue[0];
        ref var transfer = ref pair.Transfers[id];
        if (transfer.Blocking)
        {
            // Blocking operations commit in the waiting frame's next dispatch.
            // A younger Future must preserve the older registration's position.
            var pipe = pair.Pipe!;
            if (pair.Closed || (transfer.Read ? pipe.Count != 0 : pipe.Count < pipe.Capacity))
                transfer.Publish(id);
            return false;
        }
        return TryCommitBuffered(pair, id, publish: true);
    }

    private static void ProgressChannel(ChannelPair pair)
    {
        if (pair.Pipe is not null)
        {
            while (true)
            {
                bool writeFirst = MatchingSelectionHeads(pair, out int selection) &&
                    PreferSelectWrite(pair, selection);
                bool progressed = writeFirst
                    ? ProgressBuffered(pair, pair.Writes) | ProgressBuffered(pair, pair.Reads)
                    : ProgressBuffered(pair, pair.Reads) | ProgressBuffered(pair, pair.Writes);
                if (!progressed) return;
            }
        }

        while (!pair.Closed && pair.Reads.Count != 0 && pair.Writes.Count != 0)
        {
            int readId = pair.Reads[0], writeId = pair.Writes[0];
            if (MatchingSelectionHeads(pair, out int selection))
            {
                int nextRead = FindRendezvousPeer(pair, pair.Reads, selection);
                int nextWrite = FindRendezvousPeer(pair, pair.Writes, selection);
                if (nextRead == 0 && nextWrite == 0) return;
                if (nextWrite == 0 || (nextRead != 0 && PreferSelectWrite(pair, selection)))
                    readId = nextRead;
                else writeId = nextWrite;
            }
            long sent = pair.Transfers[writeId].Value;
            pair.Reads.Remove(readId);
            pair.Writes.Remove(writeId);
            pair.RendezvousTransfers++;
            CompleteChannelTransfer(pair, readId, sent, null, publish: true);
            CompleteChannelTransfer(pair, writeId, 0, null, publish: true);
        }

        if (!pair.Closed) return;
        FailRendezvousOffers(pair, pair.Reads);
        FailRendezvousOffers(pair, pair.Writes);
    }

    private static void FailRendezvousOffers(ChannelPair pair, List<int> queue)
    {
        while (queue.Count != 0)
        {
            int id = queue[0];
            queue.RemoveAt(0);
            CompleteChannelTransfer(pair, id, 0, ClosedChannelError(pair, pair.Transfers[id].Read),
                publish: true);
        }
    }

    private static int Submit(Owner owner, bool read, bool blocking)
    {
        var frame = owner.Channel!;
        var pair = frame.Pair;
        int id = AllocateChannelTransfer(pair);
        pair.Transfers[id] = new ChannelTransfer(owner, read, blocking, frame.Slots[0]);
        (read ? pair.Reads : pair.Writes).Add(id);
        if (blocking) TryCommitBuffered(pair, id);
        ProgressChannel(pair);
        return id;
    }

    private static void ConsumeTransfer(ChannelFrame frame, int id, int readSlot)
    {
        var transfer = frame.Pair.Transfers[id];
        frame.Pair.Transfers[id] = default;
        if (transfer.Failure is { } error) ExceptionDispatchInfo.Throw(error);
        if (transfer.Read) frame.Slots[readSlot] = transfer.Value;
    }

    private static bool AwaitTransfer(ChannelFrame frame, int id, int readSlot)
    {
        ref var transfer = ref frame.Pair.Transfers[id];
        if (transfer.Done)
        {
            ConsumeTransfer(frame, id, readSlot);
            return true;
        }

        frame.Waiting = id;
        frame.ReadSlot = readSlot;
        if (transfer.Read) frame.Pair.ReadParks++;
        else frame.Pair.WriteParks++;
        return false;
    }

    private static void CompleteJoin(ChannelFrame frame, int slot)
    {
        if (frame.Pair.FirstFailure is { } error) ExceptionDispatchInfo.Throw(error);
        frame.Slots[slot] = frame.Pair.SenderValue;
    }

    private static void RunChannelTurn(Owner owner)
    {
        bool terminal;
        try
        {
            terminal = AdvanceChannel(owner);
            var pair = owner.Channel!.Pair;
            if (!terminal && pair.Receiver.Channel!.IsWaiting &&
                (pair.SenderRetired || pair.Sender.Channel!.IsWaiting))
                throw new InvalidOperationException("Channel frames are waiting without a possible transfer");
        }
        catch (Exception error)
        {
            owner.Fail(error);
            terminal = true;
        }
        if (terminal) RetireChannel(owner);
    }

    private static bool AdvanceChannel(Owner owner)
    {
        var frame = owner.Channel!;
        var pair = frame.Pair;
        if (pair.FirstFailure is { } failure) ExceptionDispatchInfo.Throw(failure);
        if (frame.Producer && pair.ReceiverRetired)
            throw new InvalidOperationException("Channel receiver retired before the sender");
        if (frame.JoinSlot != 0)
        {
            CompleteJoin(frame, frame.JoinSlot);
            frame.JoinSlot = 0;
        }
        if (frame.Waiting != 0)
        {
            int id = frame.Waiting;
            ref var waiting = ref pair.Transfers[id];
            waiting.Queued = false;
            if (!waiting.Done && (!waiting.Blocking || !TryCommitBuffered(pair, id))) return false;
            frame.Waiting = 0;
            ConsumeTransfer(frame, id, frame.ReadSlot);
            ProgressChannel(pair);
        }

        for (;;)
        {
            int step = owner.Execute(out ulong operand);
            switch (step)
            {
                case StepComplete:
                    return true;
                case StepCooperate:
                    lock (Gate) EnqueueLocked(owner);
                    return false;
                case StepSleep:
                    Park(owner, operand);
                    return false;
                case StepReadChannel or StepWriteChannel:
                {
                    bool read = step == StepReadChannel;
                    int slot = read ? RequireTarget(frame, operand) : 0;
                    int transfer = Submit(owner, read, blocking: true);
                    if (!AwaitTransfer(frame, transfer, slot))
                    {
                        ProgressChannel(pair);
                        return false;
                    }
                    break;
                }
                case StepBeginChannelRead or StepBeginChannelWrite:
                {
                    int id = RequireReceipt(operand);
                    var receipts = frame.Receipts ??= new int[MaxSuspensionSteps + 1];
                    if (receipts[id] != 0)
                        throw new InvalidOperationException("Compiled channel receipt already registered");
                    bool read = step == StepBeginChannelRead;
                    int transfer = Submit(owner, read, blocking: false);
                    receipts[id] = transfer;
                    if (!pair.Transfers[transfer].Done)
                    {
                        if (read) pair.PendingReadSubmissions++;
                        else pair.PendingWriteSubmissions++;
                    }
                    break;
                }
                case StepBeginChannelSelect:
                    SubmitChannelSelect(owner, operand);
                    break;
                case StepAwaitChannelRead or StepAwaitChannelWrite:
                {
                    bool read = step == StepAwaitChannelRead;
                    int slot = read ? RequireTarget(frame, operand >> 32) : 0;
                    int id = RequireReceipt(read ? operand & uint.MaxValue : operand);
                    int transfer = frame.Receipts?[id] ?? 0;
                    if (transfer == 0 || pair.Transfers[transfer].Read != read)
                        throw new InvalidOperationException("Missing or mismatched compiled channel receipt");
                    frame.Receipts![id] = 0;
                    if (!AwaitTransfer(frame, transfer, slot)) return false;
                    break;
                }
                case StepJoinChannelProducer when !frame.Producer:
                {
                    int slot = RequireTarget(frame, operand);
                    if (!pair.SenderRetired)
                    {
                        frame.JoinSlot = slot;
                        pair.JoinParks++;
                        return false;
                    }
                    CompleteJoin(frame, slot);
                    break;
                }
                default:
                    throw new InvalidOperationException("Invalid compiled channel transition");
            }
        }
    }

    private static void RevokeTransfers(ChannelPair pair, List<int> queue, Owner owner)
    {
        for (int i = queue.Count - 1; i >= 0; i--)
        {
            int id = queue[i];
            if (!ReferenceEquals(pair.Transfers[id].Owner, owner)) continue;
            queue.RemoveAt(i);
            pair.Transfers[id] = default;
        }
    }

    private static void RetireChannel(Owner owner)
    {
        var frame = owner.Channel!;
        var pair = frame.Pair;
        RevokeTransfers(pair, pair.Reads, owner);
        RevokeTransfers(pair, pair.Writes, owner);
        if (frame.Waiting != 0) pair.Transfers[frame.Waiting] = default;
        if (frame.Receipts is not null)
        {
            foreach (int id in frame.Receipts)
                if (id != 0) pair.Transfers[id] = default;
        }
        frame.Waiting = 0;
        frame.Receipts = null;
        pair.FirstFailure ??= owner.Outcome.Exception?.InnerException;
        var receiver = pair.Receiver.Channel!;
        if (!frame.Producer || pair.FirstFailure is not null ||
            (receiver.Waiting != 0 && receiver.IsWaiting))
        {
            pair.Closed = true;
            pair.Pipe?.Close();
        }
        // For a retiring receiver, suppress all further sender guest work
        // before publishing any ready ticket from channel closure.
        if (!frame.Producer) pair.ReceiverRetired = true;
        ProgressChannel(pair);
        if (!frame.Producer || pair.FirstFailure is not null)
        {
            // Revocation wakes the peer for its normal retirement path. If
            // expiry already enqueued it, the same fault fence applies there.
            var peer = frame.Producer ? pair.Receiver : pair.Sender;
            lock (Gate)
            {
                if (RemoveSleepLocked(peer)) EnqueueLocked(peer);
            }
        }
        if (frame.Producer)
        {
            pair.SenderValue = frame.Slots[0];
            pair.SenderRetired = true;
            Retire(owner);
            if (receiver.JoinSlot != 0 && !pair.ReceiverRetired)
            {
                receiver.JoinQueued = true;
                lock (Gate) EnqueueLocked(pair.Receiver);
            }
        }
        else
        {
            Retire(owner);
        }
    }

    public static async Task<ChannelReceipt> RunChannelAsync(ChannelProgram program)
    {
        ArgumentNullException.ThrowIfNull(program);
        int capacity = program(-1, [], out _);
        if (capacity is < 0 or > MaxChannelCapacity)
            throw new InvalidOperationException("Invalid compiled channel capacity");
        var pair = new ChannelPair(capacity);
        var receiver = new Owner(null, null, null, new ChannelFrame(pair, program, false));
        var sender = new Owner(null, null, null, new ChannelFrame(pair, program, true));
        pair.Receiver = receiver;
        pair.Sender = sender;
        AdmitPair(receiver, sender, startProducer: true);

        DrainCaller();
        await Task.WhenAll(receiver.PhysicalDone, sender.PhysicalDone).ConfigureAwait(false);
        _ = sender.Outcome.Exception;
        _ = receiver.Outcome.Exception;
        if (pair.FirstFailure is { } error) ExceptionDispatchInfo.Throw(error);
        return new ChannelReceipt(await receiver.Outcome.ConfigureAwait(false),
            pair.ReadParks, pair.WriteParks, pair.JoinParks,
            sender.TimerHandoffs + receiver.TimerHandoffs, true)
        {
            RendezvousTransfers = pair.RendezvousTransfers,
            PendingReadSubmissions = pair.PendingReadSubmissions,
            PendingWriteSubmissions = pair.PendingWriteSubmissions,
            SelectWinners = pair.SelectWinners,
            SelectLosers = pair.SelectLosers
        };
    }
}

namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    public const int StepYieldIterator = 6;
    public const int StepNextIterator = 7;
    public const int StepCloseIterator = 8;
    public const int StepStoreIteratorLocal = 9;

    public sealed record IteratorReceipt(long Value, int DemandParks, int YieldParks,
        int TimerParks, int ConsumerCooperations, bool BothFramesRetired);

    // The pair's shared dispatch claim serializes access to its protocol
    // state, even when different carriers execute successive turns.
    internal sealed class IteratorPair
    {
        internal Owner Producer = null!;
        internal Owner? Puller;
        internal int PullSlot;
        internal bool ProducerRetired;
        internal int DemandParks;
        internal int YieldParks;
        internal readonly TaskCompletionSource<IteratorReceipt> Completed =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    internal sealed class IteratorFrame(IteratorPair pair, ChannelProgram program, bool producer)
        : PairFrame(program, producer)
    {
        internal readonly IteratorPair Pair = pair;
    }

    private static void RunIteratorTurn(Owner owner)
    {
        try
        {
            if (!AdvanceIterator(owner)) return;
        }
        catch (Exception error)
        {
            owner.Fail(error);
        }
        RetireIteratorTurn(owner);
    }

    private static void RetireIteratorTurn(Owner owner)
    {
        var frame = owner.Iterator!;
        var pair = frame.Pair;
        if (frame.Producer)
        {
            RetireIteratorProducer(pair);
            if (pair.Puller is not { } puller) return;
            if (owner.Outcome.IsCompletedSuccessfully)
                PublishIteratorPull(pair, ended: true, 0);
            else
            {
                pair.Puller = null;
                puller.Fail(owner.Outcome.Exception?.InnerException ??
                    new InvalidOperationException("Async iterator producer did not complete"));
                Retire(puller);
                CompleteIterator(pair, puller, 0);
            }
        }
        else
        {
            // A running consumer has no outstanding pull. Its producer is
            // dormant after yield, fresh, or retired. Scope exit closes it.
            long value = frame.Slots[0];
            RetireIteratorProducer(pair);
            Retire(owner);
            CompleteIterator(pair, owner, value);
        }
    }

    private static bool AdvanceIterator(Owner owner)
    {
        var frame = owner.Iterator!;
        var pair = frame.Pair;
        for (;;)
        {
            switch (owner.Execute(out ulong operand))
            {
                case StepComplete:
                    return true;
                case StepCooperate:
                    lock (Gate) EnqueueLocked(owner);
                    return false;
                case StepSleep:
                    Park(owner, operand);
                    return false;
                case StepStoreIteratorLocal when frame.Producer:
                    break;
                case StepYieldIterator when frame.Producer && pair.Puller is not null:
                    pair.YieldParks++;
                    PublishIteratorPull(pair, ended: false, frame.Slots[0]);
                    return false;
                case StepNextIterator when !frame.Producer && pair.Puller is null:
                {
                    if (operand == 0 || operand >= (ulong)frame.Slots.Length - 1)
                        throw new InvalidOperationException("Invalid iterator result frame slots");
                    int slot = (int)operand;
                    if (pair.ProducerRetired)
                    {
                        StoreIteratorResult(frame, slot, ended: true, 0);
                        break;
                    }
                    pair.PullSlot = slot;
                    pair.Puller = owner;
                    pair.DemandParks++;
                    lock (Gate) EnqueueLocked(pair.Producer);
                    return false;
                }
                case StepCloseIterator when !frame.Producer:
                    if (pair.ProducerRetired) break;
                    RetireIteratorProducer(pair);
                    lock (Gate) EnqueueLocked(owner);
                    return false;
                default:
                    throw new InvalidOperationException("Invalid compiled async iterator transition");
            }
        }
    }

    private static void StoreIteratorResult(IteratorFrame frame, int slot, bool ended, long value)
    {
        frame.Slots[slot] = value;
        frame.Slots[slot + 1] = ended ? 1 : 0;
    }

    private static void PublishIteratorPull(IteratorPair pair, bool ended, long value)
    {
        Owner puller = pair.Puller!;
        pair.Puller = null;
        StoreIteratorResult(puller.Iterator!, pair.PullSlot, ended, value);
        lock (Gate) EnqueueLocked(puller);
    }

    private static void RetireIteratorProducer(IteratorPair pair)
    {
        if (pair.ProducerRetired) return;
        pair.ProducerRetired = true;
        if (!pair.Producer.Outcome.IsCompleted) pair.Producer.SetCancelled();
        Retire(pair.Producer);
    }

    private static void CompleteIterator(IteratorPair pair, Owner consumer, long value)
    {
        _ = pair.Producer.Outcome.Exception;
        var result = consumer.Outcome;
        if (result.IsFaulted) pair.Completed.TrySetException(result.Exception!.InnerExceptions);
        else if (result.IsCanceled) pair.Completed.TrySetCanceled();
        else pair.Completed.TrySetResult(new IteratorReceipt(value, pair.DemandParks, pair.YieldParks,
            pair.Producer.TimerHandoffs + consumer.TimerHandoffs, consumer.CooperativeHandoffs,
            pair.Producer.PhysicalDone.IsCompletedSuccessfully && consumer.PhysicalDone.IsCompletedSuccessfully));
    }

    public static Task<IteratorReceipt> RunIteratorAsync(ChannelProgram program)
    {
        ArgumentNullException.ThrowIfNull(program);
        var pair = new IteratorPair();
        var consumer = new Owner(null, null, null, new IteratorFrame(pair, program, false));
        var producer = new Owner(null, null, null, new IteratorFrame(pair, program, true));
        pair.Producer = producer;
        AdmitPair(consumer, producer, startProducer: false);
        return pair.Completed.Task;
    }
}

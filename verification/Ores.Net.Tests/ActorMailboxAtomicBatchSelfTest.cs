using Ores.Net.Runtime;

// B: host-only transactional single-mailbox admission. This is deliberately
// not actor guest CIL/NativeAOT source execution and not DAG-wide fan-out.
internal static class ActorMailboxAtomicBatchSelfTest
{
    private static void NativePackedBatch()
    {
        var budget = new ActorArenaBudget(32);
        using var box = new ActorMailbox(96002, 4, 16, 8, budget);
        var cap = box.CurrentRef;
        byte[] packed = { 7, 8, 42 };
        int[] lengths = { 2, 0, 1 };
        Span<byte> output = stackalloc byte[8];
        box.Send(cap, new byte[] { 9 });
        // Late invalid length must leave the already queued message intact.
        try
        {
            box.SendPackedBatchAtomic(cap, packed, new int[] { 1, 9 });
            throw new Exception("invalid packed frame accepted");
        }
        catch (ArgumentOutOfRangeException) { }
        if (box.QueuedMessages != 1 || !box.TryReceiveInto(output, out int first) ||
            first != 1 || output[0] != 9)
            throw new Exception("late batch denial changed FIFO");
        try
        {
            box.SendPackedBatchAtomic(cap, packed, new int[] { 1 });
            throw new Exception("trailing packed bytes accepted");
        }
        catch (ArgumentException) { }
        box.SendPackedBatchAtomic(cap, packed, lengths);
        packed[0] = 99;
        if (!box.TryReceiveInto(output, out int n) || n != 2 || output[0] != 7 ||
            output[1] != 8 || !box.TryReceiveInto(output, out n) || n != 0 ||
            !box.TryReceiveInto(output, out n) || n != 1 || output[0] != 42)
            throw new Exception("packed batch snapshot or FIFO violation");
        packed[0] = 7;
        // Test-only physical pressure: reserve three of the four slots via
        // the legacy pool path. The first staged native frame succeeds, the
        // second must fail, and rollback must release exactly that first receipt.
        var poolField = typeof(ActorMailbox).GetField("_nativePool",
            System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)
            ?? throw new Exception("missing native test backing");
        var pool = (NativeFixedBufferPoolV1)(poolField.GetValue(box)
            ?? throw new Exception("missing native test pool"));
        var owner = new FixedBufferActorIdentity(1, 96002, 1);
        var held = new NativeFixedBufferPoolV1.Lease[3];
        for (int i = 0; i < held.Length; ++i)
            held[i] = pool.TryAcquire(owner) ?? throw new Exception("test pressure failed");
        try
        {
            box.SendPackedBatchAtomic(cap, packed, lengths);
            throw new Exception("physical exhaustion admitted partial batch");
        }
        catch (InvalidOperationException) { }
        if (pool.InUse != held.Length || box.QueuedMessages != 0)
            throw new Exception("partial stage failure leaked receipt or published prefix");
        foreach (var lease in held) pool.Release(lease, owner);
        if (pool.InUse != 0)
            throw new Exception("physical pressure rollback leaked backing");
        Console.WriteLine("MAILBOX_NATIVE_PACKED_ROLLBACK_PASS staged=1 published=0");
        for (int pass = 0; pass < 2; ++pass)
        {
            long before = GC.GetAllocatedBytesForCurrentThread();
            for (int i = 0; i < 4096; ++i)
            {
                box.SendPackedBatchAtomic(cap, packed, lengths);
                if (!box.TryReceiveInto(output, out n) || n != 2 || output[0] != 7 ||
                    !box.TryReceiveInto(output, out n) || n != 0 ||
                    !box.TryReceiveInto(output, out n) || n != 1 || output[0] != 42)
                    throw new Exception("native packed batch lost frames");
            }
            if (pass == 1 && GC.GetAllocatedBytesForCurrentThread() - before != 0)
                throw new Exception("warmed packed batch allocated");
        }
        box.SendPackedBatchAtomic(cap, packed, lengths);
        try
        {
            box.SendPackedBatchAtomic(cap, packed, lengths);
            throw new Exception("over-capacity packed batch accepted");
        }
        catch (InvalidOperationException) { }
        if (box.QueuedMessages != 3) throw new Exception("capacity denial changed count");
        box.Stop();
        if (box.QueuedMessages != 0 || budget.ReservedBytes != 0)
            throw new Exception("packed batch retirement leaked resources");
        Console.WriteLine("MAILBOX_NATIVE_PACKED_BATCH_PASS batches=4096 frames=12288 managed_bytes=0");
    }

    public static void Run()
    {
        static IReadOnlyList<ReadOnlyMemory<byte>> Frames(params byte[][] values) =>
            values.Select(value => (ReadOnlyMemory<byte>)value).ToArray();

        var box = new ActorMailbox(96001, maxMessages: 3, maxQueuedBytes: 6);
        var authority = box.CurrentRef;
        byte[] mutable = { 7, 8 };
        box.SendBatchAtomic(authority, Frames(mutable, new byte[] { 9 }, new byte[] { 10 }));
        mutable[0] = 99;
        if (box.QueuedMessages != 3 ||
            !box.TryReceive(out var first) || first is null || first[0] != 7 ||
            !box.TryReceive(out var second) || second is null || second[0] != 9 ||
            !box.TryReceive(out var third) || third is null || third[0] != 10)
            throw new Exception("atomic batch lost FIFO or leaked borrowed sender alias");

        box.Send(authority, new byte[] { 1, 2 });
        var fullRejected = false;
        try { box.SendBatchAtomic(authority, Frames(new byte[] { 3, 4 }, new byte[] { 5, 6, 7 })); }
        catch (InvalidOperationException) { fullRejected = true; }
        if (!fullRejected || box.QueuedMessages != 1 ||
            !box.TryReceive(out var stillFirst) || stillFirst is null ||
            !stillFirst.SequenceEqual(new byte[] { 1, 2 }))
            throw new Exception("byte-overflow batch partially published DATA");

        box.SendBatchAtomic(authority, Frames(new byte[] { 3, 4 }, new byte[] { 5, 6 }));
        if (box.QueuedMessages != 2)
            throw new Exception("failed admission leaked byte quota");
        var countRejected = false;
        try { box.SendBatchAtomic(authority, Frames(new byte[] { 7 }, new byte[] { 8 })); }
        catch (InvalidOperationException) { countRejected = true; }
        if (!countRejected || box.QueuedMessages != 2)
            throw new Exception("message-count overrun partially published DATA");

        box.Stop();
        var stoppedRejected = false;
        try { box.SendBatchAtomic(authority, Frames(new byte[] { 7 })); }
        catch (InvalidOperationException) { stoppedRejected = true; }
        if (!stoppedRejected || box.QueuedMessages != 0)
            throw new Exception("STOP admitted actor DATA");
        var next = box.Restart();
        var staleRejected = false;
        try { box.SendBatchAtomic(authority, Frames(new byte[] { 7 })); }
        catch (InvalidOperationException) { staleRejected = true; }
        if (!staleRejected || box.QueuedMessages != 0)
            throw new Exception("stale generation resurrected old mailbox authority");
        box.SendBatchAtomic(next, Frames(new byte[] { 42 }));
        if (!box.TryReceive(out var revived) || revived is null || revived[0] != 42)
            throw new Exception("new generation failed bounded atomic batch admission");
        box.Dispose();

        // Stop vs an entire batch is serialized by the same mailbox lock.
        // Racing batch/stop may either admit everything then scrub on stop,
        // or deny everything. There must be no partially-visible suffix.
        for (var trial = 0; trial < 128; ++trial)
        {
            using var racing = new ActorMailbox((ulong)(100000 + trial), 4, 16);
            var cap = racing.CurrentRef;
            var ready = new System.Threading.ManualResetEventSlim();
            var a = Task.Run(() => {
                ready.Wait();
                try { racing.SendBatchAtomic(cap, Frames(new byte[] { 1 }, new byte[] { 2 })); }
                catch (InvalidOperationException) { }
            });
            var b = Task.Run(() => { ready.Wait(); racing.Stop(); });
            ready.Set();
            Task.WaitAll(a, b);
            if (racing.QueuedMessages != 0)
                throw new Exception("race allowed DATA past STOP");
            try { racing.SendBatchAtomic(cap, Frames(new byte[] { 3 })); }
            catch (InvalidOperationException) { continue; }
            throw new Exception("post-STOP batch admission bypass");
        }
        NativePackedBatch();
        Console.WriteLine("PASS .NET bounded atomic actor-turn DATA, alias isolation, quota, stop/restart fence, 128 races (HOST_ONLY)");
    }
}

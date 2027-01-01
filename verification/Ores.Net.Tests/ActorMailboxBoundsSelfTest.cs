using Ores.Net.Runtime;

internal static class ActorMailboxBoundsSelfTest
{
    private static void CallerOwnedReceive()
    {
        Span<byte> output = stackalloc byte[8];
        foreach (bool native in new[] { false, true })
        {
            var budget = new ActorArenaBudget(1024);
            using var box = native ? new ActorMailbox(6, 32, 256, 8, budget)
                                   : new ActorMailbox(6, 32, 256);
            var cap = box.CurrentRef;
            byte[] input = { 7, 8, 9 };
            box.Send(cap, input);
            input[0] = 99;
            output.Fill(0xA5);
            if (box.TryReceiveInto(output[..2], out int shortCount) || shortCount != 0 ||
                box.QueuedMessages != 1 || output[0] != 0xA5 || output[1] != 0xA5)
                throw new Exception("short destination changed FIFO or bytes");
            if (!box.TryReceiveInto(output, out int n) || n != 3 ||
                output[0] != 7 || output[1] != 8 || output[2] != 9 || output[3] != 0xA5)
                throw new Exception("caller-owned receive did not preserve DATA snapshot");
            box.EnqueueTrustedDispatch(cap);
            box.Send(cap, ReadOnlySpan<byte>.Empty);
            output.Fill(0xA5);
            if (box.TryReceiveInto(output, out n) || n != 0 || output[0] != 0xA5 ||
                box.QueuedMessages != 2 || !box.TryReceiveEmptyDispatch(out _))
                throw new Exception("caller-owned receive stole CONTROL");
            if (!box.TryReceiveInto(Span<byte>.Empty, out n) || n != 0 ||
                box.TryReceiveInto(output, out n) || n != 0 || output[0] != 0xA5)
                throw new Exception("empty DATA or empty FIFO misclassified");
            // Warm full queue and receive path; measure only the synchronous
            // receive operation; also measure the complete native cycle below.
            input[0] = 42;
            for (int pass = 0; pass < 128; ++pass)
            {
                for (int i = 0; i < 32; ++i) box.Send(cap, input);
                for (int i = 0; i < 32; ++i)
                    if (!box.TryReceiveInto(output, out n) || n != 3 || output[0] != 42)
                        throw new Exception("warm receive lost DATA");
            }
            long allocated = 0;
            for (int pass = 0; pass < 128; ++pass)
            {
                for (int i = 0; i < 32; ++i) box.Send(cap, input);
                long before = GC.GetAllocatedBytesForCurrentThread();
                for (int i = 0; i < 32; ++i)
                    if (!box.TryReceiveInto(output, out n) || n != 3 || output[0] != 42)
                        throw new Exception("measured receive lost DATA");
                allocated += GC.GetAllocatedBytesForCurrentThread() - before;
            }
            if (allocated != 0 || box.QueuedMessages != 0)
                throw new Exception("caller-owned receive allocated or leaked FIFO entries");
            if (native)
            {
                long cycleBefore = GC.GetAllocatedBytesForCurrentThread();
                for (int pass = 0; pass < 128; ++pass)
                {
                    for (int i = 0; i < 32; ++i) box.Send(cap, input);
                    for (int i = 0; i < 32; ++i)
                        if (!box.TryReceiveInto(output, out n) || n != 3 || output[0] != 42)
                            throw new Exception("native value cycle lost DATA");
                }
                if (GC.GetAllocatedBytesForCurrentThread() - cycleBefore != 0 ||
                    box.QueuedMessages != 0)
                    throw new Exception("native value send/receive cycle allocated");
                Console.WriteLine("MAILBOX_NATIVE_VALUE_CYCLE_PASS cycles=4096 managed_bytes=0");
            }
            box.Stop();
            output.Fill(0xA5);
            if (box.TryReceiveInto(output, out n) || n != 0 || output[0] != 0xA5 ||
                budget.ReservedBytes != 0)
                throw new Exception("stopped receive or native budget retirement failed");
            Console.WriteLine($"MAILBOX_CALLER_RECEIVE_PASS native={native} cycles=4096 managed_bytes=0");
        }
    }

    private static void ValueReceiptBoundaries()
    {
        static void Deny(Action action)
        {
            try { action(); }
            catch (InvalidOperationException) { return; }
            throw new Exception("invalid mailbox receipt was admitted");
        }
        var budget = new ActorArenaBudget(16);
        using var pool = new NativeFixedBufferPoolV1(1, 8, budget);
        using var foreign = new NativeFixedBufferPoolV1(1, 8, budget);
        var owner = new FixedBufferActorIdentity(1, 6, 1);
        var wrong = new FixedBufferActorIdentity(1, 6, 2);
        var bytes = new byte[] { 42, 7, 8 };
        var output = new byte[] { 99, 99, 99 };
        var first = pool.TryStoreMailbox(owner, bytes) ?? throw new Exception("receipt missing");
        var copy = first;
        if (pool.TryAcquire(owner) is not null || pool.TryStoreMailbox(owner, bytes) is not null)
            throw new Exception("mailbox and object lease double-admitted same slot");
        Deny(() => foreign.ReleaseMailbox(first, owner));
        Deny(() => pool.ReleaseMailbox(first, wrong));
        Deny(() => pool.ReleaseMailbox(default, owner));
        Deny(() => pool.CopyOutAndRelease(first, owner, output.AsSpan(0, 2)));
        if (output[0] != 99 || pool.InUse != 1)
            throw new Exception("denied copy changed caller or live count");
        pool.CopyOutAndRelease(first, owner, output);
        if (output[0] != 42 || output[1] != 7 || output[2] != 8 || pool.InUse != 0)
            throw new Exception("value receipt failed exact copy/release");
        Deny(() => pool.ReleaseMailbox(copy, owner));
        var second = pool.TryStoreMailbox(owner, new byte[] { 11 }) ??
            throw new Exception("slot did not reopen");
        Deny(() => pool.ReleaseMailbox(copy, owner));
        Deny(() => pool.CopyOutAndRelease(second with { Length = 3 }, owner, output));
        if (pool.InUse != 1 || second.Generation <= first.Generation)
            throw new Exception("generation or physical charge lost");
        pool.Retire();
        if (pool.TryStoreMailbox(owner, bytes) is not null || pool.IsQuiescent ||
            budget.ReservedBytes != 16)
            throw new Exception("retirement did not retain outstanding backing");
        Deny(() => pool.CopyOutAndRelease(second, owner, output.AsSpan(0, 1)));
        pool.ReleaseMailbox(second, owner);
        if (!pool.IsQuiescent || budget.ReservedBytes != 8)
            throw new Exception("physical reclaim missing");
        Deny(() => pool.ReleaseMailbox(second, owner));
        foreign.Retire();
        if (budget.ReservedBytes != 0) throw new Exception("budget leak");
        Console.WriteLine("MAILBOX_VALUE_RECEIPT_BOUNDARY_PASS");
    }

    private static void BorrowedDispatch()
    {
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = 2, MailboxMessages = 32, MailboxBytes = 256,
            NativeMailboxSlotBytes = 8, ActorPersistentBytes = 256,
            ActorScratchBytes = 64, ActorStackBytes = 16, NativeBudgetBytes = 4096
        });
        int seen = 0;
        int failures = 0;
        ActorContext? retained = null;
        var actor = runtime.SpawnBorrowed(ActorKind.Private, (context, message) =>
        {
            int expected = seen;
            if (message.Length != expected % 9)
                Interlocked.Increment(ref failures);
            else
                for (int i = 0; i < message.Length; ++i)
                    if (message[i] != (byte)(expected + i))
                        Interlocked.Increment(ref failures);
            retained = context;
            Interlocked.Increment(ref seen);
        });
        Span<byte> input = stackalloc byte[8];
        for (int batch = 0; batch < 128; ++batch)
        {
            for (int j = 0; j < 32; ++j)
            {
                int n = batch * 32 + j;
                for (int i = 0; i < input.Length; ++i) input[i] = (byte)(n + i);
                runtime.Send(actor, input[..(n % 9)]);
                input.Clear();
            }
            if (!SpinWait.SpinUntil(() => runtime.CompletedMessages == (batch + 1) * 32L,
                TimeSpan.FromSeconds(15)))
                throw new Exception("borrowed actor dispatch timed out");
        }
        if (seen != 4096 || failures != 0 || runtime.FaultedTurns != 0 || retained is null)
            throw new Exception("borrowed dispatch lost snapshot or FIFO order");
        try
        {
            retained.AllocatePersistent(1);
            throw new Exception("retained context became active");
        }
        catch (InvalidOperationException) { }
        var malformed = runtime.SpawnBorrowed(ActorKind.Private, (_, message) =>
        {
            if (message.Length != 8) throw new InvalidOperationException("wrong frame width");
        });
        runtime.Send(malformed, ReadOnlySpan<byte>.Empty);
        if (!SpinWait.SpinUntil(() => runtime.FaultedTurns == 1 && runtime.LiveActors == 1,
            TimeSpan.FromSeconds(15)))
            throw new Exception("borrowed handler fault failed to retire actor");
        input.Clear();
        runtime.Send(actor, input[..1]);
        if (!SpinWait.SpinUntil(() => runtime.CompletedMessages == 4097, TimeSpan.FromSeconds(15)) ||
            failures != 0)
            throw new Exception("borrowed sibling fault damaged healthy actor");
        runtime.Dispose();
        if (runtime.NativeReservedBytes != 0)
            throw new Exception("borrowed dispatch leaked native backing");
        Console.WriteLine("ACTOR_BORROWED_DISPATCH_PASS messages=4097 sibling_faults=1 retired_native_bytes=0");
    }

    public static void Run()
    {
        static void DenyLimit(Action action)
        {
            try { action(); }
            catch (ArgumentOutOfRangeException) { return; }
            throw new Exception("unbounded actor mailbox accepted");
        }
        static void DenySend(Action action)
        {
            try { action(); }
            catch (InvalidOperationException) { return; }
            throw new Exception("actor mailbox capacity bypass");
        }
        DenyLimit(() => _ = new ActorMailbox(1, int.MaxValue, 1));
        DenyLimit(() => _ = new ActorMailbox(1, 1, int.MaxValue));
        DenyLimit(() => _ = new ActorMailbox(1, ActorMailbox.MaxMailboxMessages + 1, 1));
        DenyLimit(() => _ = new ActorMailbox(1, 1, ActorMailbox.MaxMailboxBytes + 1));
        var box = new ActorMailbox(2, ActorMailbox.MaxMailboxMessages,
            ActorMailbox.MaxMailboxBytes);
        var reference = box.CurrentRef;
        var input = new byte[ActorMailbox.MaxMessageBytes];
        input[0] = 7;
        for (var i = 0; i < 16; ++i) box.Send(reference, input);
        DenySend(() => box.Send(reference, input));
        input[0] = 9;
        if (!box.TryReceive(out var first) || first is null || first[0] != 7)
            throw new Exception("payload ownership violation");
        box.Send(reference, input);
        DenySend(() => box.Send(reference, input));
        box.Stop();
        DenySend(() => box.Send(reference, input));
        var fresh = box.Restart();
        DenySend(() => box.Send(reference, input));
        box.Send(fresh, Array.Empty<byte>());
        if (!box.TryReceive(out var empty) || empty is null || empty.Length != 0)
            throw new Exception("empty mailbox DATA was lost");
        var single = new ActorMailbox(3, maxMessages: 1, maxQueuedBytes: 1);
        var refSingle = single.CurrentRef;
        single.Send(refSingle, Array.Empty<byte>());
        DenySend(() => single.Send(refSingle, Array.Empty<byte>()));
        if (!single.TryReceive(out _)) throw new Exception("empty slot was not received");
        single.Send(refSingle, new byte[] { 42 });
        if (!single.TryReceive(out var payload) || payload is null || payload[0] != 42)
            throw new Exception("slot not released");
        // Disposal is terminal authority retirement, unlike a restartable Stop.
        // Inspect only the already-owned DATA array to prove queued secrets
        // are physically scrubbed rather than merely removed from the queue.
        var disposable = new ActorMailbox(4, maxMessages: 2, maxQueuedBytes: 8);
        var leased = disposable.CurrentRef;
        var sensitive = new byte[] { 7, 8, 9 };
        disposable.Send(leased, sensitive);
        var pendingField = typeof(ActorMailbox).GetField("_messages",
            System.Reflection.BindingFlags.Instance |
            System.Reflection.BindingFlags.NonPublic)
            ?? throw new Exception("Cannot inspect owned mailbox DATA for scrubbing");
        var queue = (System.Collections.IEnumerable)pendingField.GetValue(disposable)!;
        var enumerator = queue.GetEnumerator();
        if (!enumerator.MoveNext()) throw new Exception("Missing owned mailbox envelope");
        object envelope = enumerator.Current;
        var ownedBytes = (byte[])(envelope.GetType().GetProperty("Payload")?.GetValue(envelope)
            ?? throw new Exception("Missing owned DATA payload"));
        sensitive[0] = 99;
        if (ownedBytes[0] != 7)
            throw new Exception("Mailbox did not take a private DATA copy");
        disposable.Dispose();
        disposable.Dispose(); // idempotent and still terminal
        if (ownedBytes.Any(value => value != 0))
            throw new Exception("Disposed mailbox retained queued DATA bytes");
        if (disposable.TryReceive(out _))
            throw new Exception("Disposed mailbox delivered an erased envelope");
        DenySend(() => disposable.Send(leased, sensitive));
        try
        {
            _ = disposable.Restart();
            throw new Exception("Disposed mailbox resurrected local ActorRef authority");
        }
        catch (ObjectDisposedException) { }

        // Warm the private queue once. Empty DATA uses the shared empty byte array,
        // not a retainable nonempty buffer that could later expose another turn.
        using var warmed = new ActorMailbox(5, maxMessages: 32, maxQueuedBytes: 32);
        var cap = warmed.CurrentRef;
        for (int i = 0; i < 32; ++i) warmed.Send(cap, ReadOnlySpan<byte>.Empty);
        for (int i = 0; i < 32; ++i)
            if (!warmed.TryReceive(out var emptyWarm) || emptyWarm is null || emptyWarm.Length != 0)
                throw new Exception("warmup DATA lost");
        for (int i = 0; i < 4096; ++i)
        {
            warmed.Send(cap, ReadOnlySpan<byte>.Empty);
            if (!warmed.TryReceive(out _)) throw new Exception("warmup queue not drained");
        }
        long before = GC.GetAllocatedBytesForCurrentThread();
        for (int i = 0; i < 4096; ++i)
        {
            warmed.Send(cap, ReadOnlySpan<byte>.Empty);
            if (!warmed.TryReceive(out var received) || received is null || received.Length != 0)
                throw new Exception("measured empty DATA lost");
        }
        long allocated = GC.GetAllocatedBytesForCurrentThread() - before;
        if (allocated != 0 || warmed.QueuedMessages != 0)
            throw new Exception("warmed empty mailbox metadata allocated or leaked queue entries");
        Console.WriteLine("MAILBOX_EMPTY_METADATA_PASS cycles=4096 managed_bytes=0");
        CallerOwnedReceive();
        ValueReceiptBoundaries();
        BorrowedDispatch();
        Console.WriteLine("PASS .NET mailbox limits, exact byte refund, empty data, restart, dispose scrub");
    }
}

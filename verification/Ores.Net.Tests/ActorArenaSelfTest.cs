using Ores.Net.Runtime;
using System.Reflection;

internal static class ActorArenaSelfTest
{
    public static void Run()
    {
        CheckedFourByteRefsRejectForeignAndStaleTargets();
        CheckedRef32SurvivesDynamicBackingGrowth();
        DemandBackedGrowthPreservesActorRootsAndBudget();
        DemandBackedPeakChargeDeniesNetOnlyGrowth();
        DemandBackedGrowthDeniedDuringFfiPin();
        DemandBackedScratchAndQuiescentPin();
        PersistentAndScratchLifetimes();
        SlotTablesGrowUpToTheirLimit();
        ReadLoanFreezesAllocationAcrossTurns();
        PairedLoanAndRetirementLeavePeerWritable();
        LifetimePinDelaysPhysicalReclaim();
        ActorArenaExternalCompletionSelfTest.Run();
        AggregateBudgetAdmissionIsNeutral();
        RepeatedQuotaDenialPreservesTailAndSibling();
        RuntimeBudgetsAlsoChargeProcessLimit();
        PairedReservationReceiptRaces();
        PersistentRootWithTailTempsDoesNotExhaustArena();
        RetirementSealsAdmissionButAllowsTurnCleanup();
        CancellationSealsTurnAdmissionWithoutRevokingPins();
        LexicalChildCancellationAndExitDebt();
        LexicalDepthBoundaryAndPinnedRetirement();
        LexicalCancellationAdmissionRace();
        ChildCancellationRacePreservesParentAndSibling();
        AllRetirementGateOrdersPreserveBudget();
        CrossArenaAuthorityAndGenerationFences();
        ForgedMetadataCannotAcquireMemoryAuthority();
        ActiveTurnRequiresExactTokenAndCarrier();
        ForgedLoanAndPinCannotPrematurelyReclaim();
        Console.WriteLine("PASS .NET actor-owned unmanaged arena, loans, pins and quiescent reclaim");
    }

    private static void SlotTablesGrowUpToTheirLimit()
    {
        const int limit = 100;
        using var arena = new ActorArena(1, 1, persistentBytes: 64 * 1024, scratchBytes: 1024, maxAllocations: limit);
        ActorArenaTurn turn = arena.EnterTurn(1, 1);
        var handles = new ActorArenaHandle[limit];
        var cell = new byte[4];
        for (int i = 0; i < limit; i++)
        {
            handles[i] = arena.AllocatePersistent(turn, 4);
            BitConverter.TryWriteBytes(cell, i);
            arena.Write(turn, handles[i], 0, cell);
        }
        ExpectInvalid(() => arena.AllocatePersistent(turn, 4), "slot limit stays exact");
        for (int i = 0; i < limit; i++)
        {
            arena.Read(turn, handles[i], 0, cell);
            Require(BitConverter.ToInt32(cell) == i, "handles from before a growth keep their slot");
        }
        for (int i = 0; i < limit; i++) arena.ReleasePersistent(turn, handles[i]);
        for (int i = 0; i < limit; i++) _ = arena.AllocatePersistent(turn, 4);
        ExpectInvalid(() => arena.AllocatePersistent(turn, 4), "freed slots are reused, not added");
        ExpectInvalid(() => arena.ReleasePersistent(turn, handles[0]), "an old handle stays stale");
        turn.Dispose();

        long before = GC.GetAllocatedBytesForCurrentThread();
        using var idle = new ActorArena(2, 1, persistentBytes: 64 * 1024, scratchBytes: 1024);
        long bytes = GC.GetAllocatedBytesForCurrentThread() - before;
        Require(bytes < 8 * 1024, $"an arena with the default limit starts small, not {bytes} bytes");
    }

    private static void PairedReservationReceiptRaces()
    {
        for (int round = 0; round < 128; round++)
        {
            var process = new ActorArenaBudget(7);
            var first = new ActorArenaBudget(7);
            var second = new ActorArenaBudget(7);
            using var gate = new Barrier(2);
            var receipts = new ActorArenaBudget.Reservation?[2];
            var tasks = new Task[2];
            for (int i = 0; i < 2; i++)
            {
                int k = i;
                tasks[i] = Task.Factory.StartNew(() =>
                {
                    gate.SignalAndWait();
                    try { receipts[k] = ActorArenaBudget.Reservation.Acquire(k == 0 ? first : second, process, 4); }
                    catch (InvalidOperationException) { }
                }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
            }
            Require(Task.WaitAll(tasks, TimeSpan.FromSeconds(10)), "paired admission threads finish");
            Require((receipts[0] is not null) ^ (receipts[1] is not null), "only one paired reserve fits");
            Require(process.ReservedBytes == 4 && first.ReservedBytes + second.ReservedBytes == 4, "no failed tenant debit");
            var winner = receipts[0] ?? receipts[1]!;
            var results = new bool[2];
            Parallel.Invoke(() => results[0] = winner.AcknowledgeReclaim(), () => results[1] = winner.AcknowledgeReclaim());
            Require(results[0] ^ results[1], "exact receipt refunds once");
            Require(process.ReservedBytes == 0 && first.ReservedBytes == 0 && second.ReservedBytes == 0, "both charges refunded");
            var alias = ActorArenaBudget.Reservation.Acquire(process, process, 7);
            Require(process.ReservedBytes == 7 && alias.AcknowledgeReclaim() && !alias.AcknowledgeReclaim() && process.ReservedBytes == 0, "process alias charged once");
        }
        Console.WriteLine("PAIRED_ARENA_RECEIPT_PASS rounds=128 reserve_and_refund_races=256");
    }

    private static void RepeatedQuotaDenialPreservesTailAndSibling()
    {
        using var first = new ActorArena(87001, 1, 4096, 512, 2, 2, 2);
        using var sibling = new ActorArena(87002, 1, 4096, 512, 2, 2, 2);
        ActorArenaHandle root;
        ActorArenaHandle peer;
        using (var turn = sibling.EnterTurn(87002, 1))
        {
            peer = sibling.AllocatePersistent(turn, 8);
            sibling.Write(turn, peer, 0, new byte[] { 9 });
        }
        using (var turn = first.EnterTurn(87001, 1))
        {
            root = first.AllocatePersistent(turn, 4088);
            first.Write(turn, root, 0, new byte[] { 17 });
            long reserved = first.ReservedNativeBytes;
            for (int i = 0; i < 8; i++)
            {
                ExpectInvalid(() => first.AllocatePersistent(turn, 9),
                    "quota denial must not consume the final slot or tail");
                Require(first.ReservedNativeBytes == reserved,
                    "denied allocation must not change native commitment");
            }
            var tail = first.AllocatePersistent(turn, 8);
            var bytes = new byte[1];
            first.Read(turn, tail, 0, bytes);
            Require(bytes[0] == 0, "remaining tail is usable and zeroed");
            ExpectInvalid(() => first.AllocatePersistent(turn, 1), "full arena rejects");
            first.Read(turn, root, 0, bytes);
            Require(bytes[0] == 17, "failed admission preserves root");
            var scratch = first.AllocateScratch(turn, 8);
            first.ReadScratch(turn, scratch, 0, bytes);
            Require(bytes[0] == 0, "scratch remains independent");
        }
        Require(first.Retire(), "first actor reclaims");
        using (var turn = sibling.EnterTurn(87002, 1))
        {
            var bytes = new byte[1];
            sibling.Read(turn, peer, 0, bytes);
            Require(bytes[0] == 9, "sibling bytes survive retirement");
        }
        using var restarted = new ActorArena(87001, 2, 4096, 512, 2, 2, 2);
        using (var turn = restarted.EnterTurn(87001, 2))
        {
            var fresh = restarted.AllocatePersistent(turn, 4096);
            var bytes = new byte[1];
            restarted.Read(turn, fresh, 0, bytes);
            Require(bytes[0] == 0, "restart has zeroed private bytes");
            ExpectInvalid(() => restarted.Read(turn, root, 0, bytes), "stale root denied");
        }
        Require(restarted.Retire() && sibling.Retire(), "remaining actors reclaim");
    }

    private static void CheckedFourByteRefsRejectForeignAndStaleTargets()
    {
        using var owner = new ActorArena(85001, 1, 4096, 512, 8, 2, 2);
        using var foreign = new ActorArena(85002, 1, 4096, 512, 8, 2, 2);

        ActorArenaHandle foreignObject;
        using (var otherTurn = foreign.EnterTurn(85002, 1))
            foreignObject = foreign.AllocatePersistent(otherTurn, 8);

        using (var turn = owner.EnterTurn(85001, 1))
        {
            var parent = owner.AllocatePersistent(turn, 16);
            var original = owner.AllocatePersistent(turn, 8);
            Require(owner.ReadManagedRef32(turn, parent, 0) is null,
                "uninitialized guest 32-bit field reads as null");
            owner.WriteManagedRef32(turn, parent, 0, original);

            var raw = new byte[4];
            owner.Read(turn, parent, 0, raw);
            // Parent occupies 0..15; target starts at byte 16 => (16/8)+1.
            Require(raw[0] == 3 && raw[1] == 0 && raw[2] == 0 && raw[3] == 0,
                "guest field is exactly four little-endian bytes, not a 64-bit pointer");
            Require(ReferenceEquals(owner.ReadManagedRef32(turn, parent, 0), original),
                "host ledger restores exact original issued target capability");

            ExpectInvalid(() => owner.WriteManagedRef32(turn, parent, 4, foreignObject),
                "foreign actor handle is not authority to create a ref32 edge");
            Require(owner.ReadManagedRef32(turn, parent, 4) is null,
                "denied foreign reference leaves target field null");

            using (var frozenParent = owner.BorrowRead(turn, parent))
            {
                ExpectInvalid(() => owner.WriteManagedRef32(turn, parent, 0, null),
                    "immutable read loan blocks reference field mutation");
                Require(ReferenceEquals(owner.ReadManagedRef32(turn, parent, 0), original),
                    "read-only parent snapshot retains original target");
            }

            owner.ReleasePersistent(turn, original);
            ExpectInvalid(() => owner.ReadManagedRef32(turn, parent, 0),
                "released target is stale even though its 32-bit offset remains");
            var recycled = owner.AllocatePersistent(turn, 8);
            owner.Read(turn, parent, 0, raw);
            Require(raw[0] == 3,
                "slot/offset recycling can reproduce the same raw ref32 word");
            ExpectInvalid(() => owner.ReadManagedRef32(turn, parent, 0),
                "sidecar original-generation proof prevents ref32 ABA resurrection");
            owner.WriteManagedRef32(turn, parent, 0, recycled);
            Require(ReferenceEquals(owner.ReadManagedRef32(turn, parent, 0), recycled),
                "explicitly replacing field refreshes exact generation proof");

            owner.Write(turn, parent, 0, new byte[] { 255, 255, 255, 255 });
            ExpectInvalid(() => owner.ReadManagedRef32(turn, parent, 0),
                "forged raw 32-bit field cannot authorize a different target");
            owner.WriteManagedRef32(turn, parent, 0, null);
            Require(owner.ReadManagedRef32(turn, parent, 0) is null,
                "clearing a reference writes null and removes original-generation proof");

            bool rejectedMisalignment = false;
            try { owner.ReadManagedRef32(turn, parent, 2); }
            catch (ArgumentOutOfRangeException) { rejectedMisalignment = true; }
            Require(rejectedMisalignment,
                "guest reference slot must occupy a naturally 4-byte-aligned field");
            owner.ReleasePersistent(turn, recycled);
            owner.ReleasePersistent(turn, parent);
        }
        Require(owner.Retire() && foreign.Retire(),
            "parent and foreign heap release without cross-actor ref32 escape");
    }

    private static void CheckedRef32SurvivesDynamicBackingGrowth()
    {
        using var actor = new ActorArena(86001, 1, 16384, 512, 8, 2, 2,
            demandBacked: true);
        ActorArenaHandle parent;
        ActorArenaHandle child;
        using (var turn = actor.EnterTurn(86001, 1))
        {
            parent = actor.AllocatePersistent(turn, 16);
            child = actor.AllocatePersistent(turn, 8);
            actor.WriteManagedRef32(turn, parent, 0, child);
            var enlarged = actor.AllocatePersistent(turn, 6000);
            Require(enlarged.Length == 6000 && actor.ReservedNativeBytes == 8192,
                "ref32 field remains four bytes when physical heap grows");
            Require(ReferenceEquals(actor.ReadManagedRef32(turn, parent, 0), child),
                "logical guest field and sidecar proof survive native slab relocation");
        }
        using (var resumed = actor.EnterTurn(86001, 1))
        {
            Require(ReferenceEquals(actor.ReadManagedRef32(resumed, parent, 0), child),
                "carrier-independent logical ref32 remains checked in new actor turn");
        }
        Require(actor.Retire() && actor.ReservedNativeBytes == 0,
            "post-growth actor retirement scrubs and refunds ref32 sidecar + backing");
    }

    private static void DemandBackedGrowthPreservesActorRootsAndBudget()
    {
        var budget = new ActorArenaBudget(12 * 1024);
        long processBefore = ActorArenaBudget.Process.ReservedBytes;
        using var a = new ActorArena(81001, 1, 16 * 1024, 4096, 8, 2, 2,
            budget: budget, demandBacked: true);
        using var b = new ActorArena(81002, 1, 16 * 1024, 4096, 8, 2, 2,
            budget: budget, demandBacked: true);
        using var c = new ActorArena(81003, 1, 16 * 1024, 4096, 8, 2, 2,
            budget: budget, demandBacked: true);
        Require(a.DemandBacked && a.ReservedNativeBytes == 0 &&
                b.ReservedNativeBytes == 0 && c.ReservedNativeBytes == 0 &&
                budget.ReservedBytes == 0,
            "logical actor heaps must not commit or charge maximum at spawn");

        ActorArenaHandle rootA;
        ActorArenaHandle rootB;
        ActorArenaReadLoan loan;
        using (var turnA = a.EnterTurn(81001, 1))
        {
            rootA = a.AllocatePersistent(turnA, 8);
            a.Write(turnA, rootA, 0, new byte[] { 81 });
            loan = a.BorrowRead(turnA, rootA);
        }
        using (var turnB = b.EnterTurn(81002, 1))
        {
            rootB = b.AllocatePersistent(turnB, 8);
            b.Write(turnB, rootB, 0, new byte[] { 82 });
            ExpectInvalid(() => b.Read(turnB, rootA, 0, new byte[1]),
                "foreign actor cannot dereference matching logical offset");
        }
        Require(a.ReservedNativeBytes == 4096 && b.ReservedNativeBytes == 4096 &&
                budget.ReservedBytes == 8192,
            "tenant charge matches two physical slabs rather than both maxima");
        using (var turnC = c.EnterTurn(81003, 1))
            ExpectInvalid(() => c.AllocatePersistent(turnC, 5000),
                "aggregate quota denies third actor before native backing allocation");
        Require(c.ReservedNativeBytes == 0 && budget.ReservedBytes == 8192,
            "denied third actor leaves native accounting and contents unchanged");

        using (var turnA = a.EnterTurn(81001, 1))
        {
            ExpectInvalid(() => a.AllocatePersistent(turnA, 6000),
                "growth rejects if full replacement cannot be charged");
            var unchanged = new byte[1];
            a.Read(turnA, rootA, 0, unchanged);
            Require(unchanged[0] == 81 && a.ReservedNativeBytes == 4096,
                "denied growth does not revoke live immutable borrowed root");
        }
        Require(b.Retire(), "unborrowed peer can reclaim independently");
        Require(b.ReservedNativeBytes == 0 && budget.ReservedBytes == 4096,
            "peer release restores tenant capacity");
        using (var turnA = a.EnterTurn(81001, 1))
        {
            var enlarged = a.AllocatePersistent(turnA, 6000);
            var unchanged = new byte[1];
            a.Read(turnA, rootA, 0, unchanged);
            Require(unchanged[0] == 81 && a.ReservedNativeBytes == 8192,
                "demand growth preserves old actor root under a live read loan");
            a.Write(turnA, enlarged, 0, new byte[] { 83 });
            a.Read(turnA, enlarged, 0, unchanged);
            Require(unchanged[0] == 83, "grown allocation is writable by owner");
            ExpectInvalid(() => a.Write(turnA, rootA, 0, new byte[] { 0 }),
                "immutable read loan still forbids mutation after slab relocation");
        }
        Require(!a.Retire(), "loan must delay physically freeing enlarged actor heap");
        Require(budget.ReservedBytes == 8192 && a.ReservedNativeBytes == 8192,
            "logical stop retains charged heap until last borrower exits");
        loan.Dispose();
        Require(a.IsReclaimed && a.ReservedNativeBytes == 0 &&
                budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
            "physical retirement refunds tenant and process exactly once");
        Require(c.Retire() && c.IsReclaimed && c.ReservedNativeBytes == 0,
            "never-allocated actor also retires without a phantom refund");
    }

    // The final slab fits an 8 KiB budget, but old + replacement do not.
    // Both persistent and scratch growth must reject before allocating.
    private static void DemandBackedPeakChargeDeniesNetOnlyGrowth()
    {
        foreach (bool scratch in new[] { false, true })
        {
            var budget = new ActorArenaBudget(8192);
            long processBefore = ActorArenaBudget.Process.ReservedBytes;
            using var arena = new ActorArena(81004, 1, 8192, 8192, 4, 2, 2,
                budget: budget, demandBacked: true);
            using (var turn = arena.EnterTurn(81004, 1))
            {
                if (scratch)
                {
                    var root = arena.AllocateScratch(turn, 8);
                    arena.WriteScratch(turn, root, 0, new byte[] { 61 });
                    for (int i = 0; i < 8; i++)
                        ExpectInvalid(() => arena.AllocateScratch(turn, 5000), "scratch peak exceeds cap");
                    var tail = arena.AllocateScratch(turn, 4088);
                    var bytes = new byte[1];
                    arena.ReadScratch(turn, root, 0, bytes);
                    Require(bytes[0] == 61, "denied scratch growth preserves root");
                    arena.ReadScratch(turn, tail, 0, bytes);
                    Require(bytes[0] == 0, "denied scratch growth preserves tail");
                }
                else
                {
                    var root = arena.AllocatePersistent(turn, 8);
                    arena.Write(turn, root, 0, new byte[] { 62 });
                    for (int i = 0; i < 8; i++)
                        ExpectInvalid(() => arena.AllocatePersistent(turn, 5000), "persistent peak exceeds cap");
                    Require(arena.LiveAllocations == 1, "denied growth publishes no slot");
                    var tail = arena.AllocatePersistent(turn, 4088);
                    var bytes = new byte[1];
                    arena.Read(turn, root, 0, bytes);
                    Require(bytes[0] == 62, "denied persistent growth preserves root");
                    arena.Read(turn, tail, 0, bytes);
                    Require(bytes[0] == 0, "denied persistent growth preserves tail");
                }
                Require(arena.ReservedNativeBytes == 4096 && budget.ReservedBytes == 4096 &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + 4096,
                    "failed peak admission preserves tenant and process charge");
            }
            Require(arena.Retire() && budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
                "retirement refunds exactly the surviving slab");
        }
        Console.WriteLine("ACTOR_ARENA_PEAK_CHARGE_PASS persistent_and_scratch=2 repeated_denials=16");
    }

    private static void DemandBackedGrowthDeniedDuringFfiPin()
    {
        var budget = new ActorArenaBudget(32 * 1024);
        var arena = new ActorArena(83001, 1, 16 * 1024, 1024, 8, 2, 2,
            budget: budget, demandBacked: true);
        ActorArenaHandle root;
        ActorArenaLifetimePin external;
        using (var turn = arena.EnterTurn(83001, 1))
        {
            root = arena.AllocatePersistent(turn, 8);
            arena.Write(turn, root, 0, new byte[] { 49 });
            external = arena.AcquireLifetimePin(turn);
            ExpectInvalid(() => arena.AllocatePersistent(turn, 6000),
                "possible raw FFI pointer makes native slab relocation unsafe");
            Require(arena.ReservedNativeBytes == 4096 && budget.ReservedBytes == 4096,
                "denied growth under pin does not change native commitment");
        }
        external.Dispose();
        using (var resumed = arena.EnterTurn(83001, 1))
        {
            var grown = arena.AllocatePersistent(resumed, 6000);
            var result = new byte[1];
            arena.Read(resumed, root, 0, result);
            Require(result[0] == 49 && grown.Length == 6000,
                "growth becomes safe after last external FFI pin is released");
        }
        Require(arena.Retire() && budget.ReservedBytes == 0,
            "physically released heap is fully refunded after pin and turn exit");
    }

    private static void DemandBackedScratchAndQuiescentPin()
    {
        var budget = new ActorArenaBudget(32 * 1024);
        var arena = new ActorArena(82001, 1, 8 * 1024, 8 * 1024, 8, 2, 2,
            budget: budget, demandBacked: true);
        Require(arena.ReservedNativeBytes == 0, "dynamic scratch starts uncommitted");
        ActorArenaLifetimePin pin;
        ActorScratchHandle stale;
        using (var turn = arena.EnterTurn(82001, 1))
        {
            stale = arena.AllocateScratch(turn, 16, 8);
            arena.WriteScratch(turn, stale, 0, new byte[] { 17 });
            var expanded = arena.AllocateScratch(turn, 5000, 64);
            var buffer = new byte[1];
            arena.ReadScratch(turn, stale, 0, buffer);
            Require(buffer[0] == 17, "scratch growth preserves earlier allocations");
            arena.ReadScratch(turn, expanded, 0, buffer);
            Require(buffer[0] == 0 && arena.ReservedNativeBytes == 8192,
                "fresh grown scratch bytes are zeroed and charged");
            pin = arena.AcquireLifetimePin(turn);
        }
        using (var turn = arena.EnterTurn(82001, 1))
        {
            ExpectInvalid(() => arena.ReadScratch(turn, stale, 0, new byte[1]),
                "scratch handle from previous turn cannot survive an epoch change");
            var scratch = arena.AllocateScratch(turn, 8);
            var bytes = new byte[1];
            arena.ReadScratch(turn, scratch, 0, bytes);
            Require(bytes[0] == 0, "new turn receives scrubbed scratch");
        }
        Require(!arena.Retire() && arena.ReservedNativeBytes == 8192,
            "lifetime-only pin prevents native release after turn exit");
        pin.Dispose();
        Require(arena.IsReclaimed && budget.ReservedBytes == 0,
            "async/FFI lifetime pin defers and then permits physical refund");
    }

    private static void PersistentAndScratchLifetimes()
    {
        using var arena = new ActorArena(
            actorId: 1001, incarnation: 7,
            persistentBytes: 4096, scratchBytes: 512,
            maxAllocations: 16, maxLifetimePins: 8, maxReadLoans: 8);

        ActorArenaHandle persistent;
        ActorScratchHandle scratch;
        using (var turn = arena.EnterTurn(1001, 7))
        {
            persistent = arena.AllocatePersistent(turn, 16, alignment: 8);
            arena.Write(turn, persistent, 0, new byte[] { 1, 2, 3, 4 });

            scratch = arena.AllocateScratch(turn, 16, alignment: 16);
            arena.WriteScratch(turn, scratch, 0, new byte[] { 9, 8, 7, 6 });

            var p = new byte[4];
            var s = new byte[4];
            arena.Read(turn, persistent, 0, p);
            arena.ReadScratch(turn, scratch, 0, s);
            Require(p.AsSpan().SequenceEqual(new byte[] { 1, 2, 3, 4 }),
                "persistent bytes round trip");
            Require(s.AsSpan().SequenceEqual(new byte[] { 9, 8, 7, 6 }),
                "scratch bytes round trip");

            ExpectInvalid(() => arena.EnterTurn(1001, 7),
                "second simultaneous actor turn");
        }

        using (var resumed = arena.EnterTurn(1001, 7))
        {
            var p = new byte[4];
            arena.Read(resumed, persistent, 0, p);
            Require(p.AsSpan().SequenceEqual(new byte[] { 1, 2, 3, 4 }),
                "persistent bytes survive carrier/turn rollover");

            ExpectInvalid(() =>
            {
                var one = new byte[1];
                arena.ReadScratch(resumed, scratch, 0, one);
            }, "scratch capability must die at turn exit");

            var freshScratch = arena.AllocateScratch(resumed, 512, alignment: 8);
            var oneByte = new byte[1];
            arena.ReadScratch(resumed, freshScratch, 0, oneByte);
            Require(oneByte[0] == 0, "reused scratch capacity is zeroed");
        }

        ExpectInvalid(() => arena.EnterTurn(9999, 7), "wrong actor id");
        ExpectInvalid(() => arena.EnterTurn(1001, 8), "wrong actor incarnation");

        using var cleanup = arena.EnterTurn(1001, 7);
        arena.ReleasePersistent(cleanup, persistent);
        Require(arena.PersistentLiveBytes == 0 && arena.LiveAllocations == 0,
            "persistent quota refunded after final drop");
    }

    private static void ReadLoanFreezesAllocationAcrossTurns()
    {
        using var arena = new ActorArena(
            actorId: 2001, incarnation: 3,
            persistentBytes: 2048, scratchBytes: 256,
            maxAllocations: 8, maxLifetimePins: 4, maxReadLoans: 4);

        ActorArenaHandle handle;
        ActorArenaReadLoan loan;
        using (var turn = arena.EnterTurn(2001, 3))
        {
            handle = arena.AllocatePersistent(turn, 8);
            arena.Write(turn, handle, 0, new byte[] { 42, 0, 0, 0, 0, 0, 0, 0 });
            loan = arena.BorrowRead(turn, handle);
            Require(arena.OutstandingReadLoans == 1, "read loan charged");
        }

        using (var resumed = arena.EnterTurn(2001, 3))
        {
            var value = new byte[1];
            arena.Read(resumed, handle, 0, value);
            Require(value[0] == 42, "loaned persistent value survives suspension");

            ExpectInvalid(() => arena.Write(resumed, handle, 0, new byte[] { 99 }),
                "live shared/read loan blocks mutation");
            ExpectInvalid(() => arena.ReleasePersistent(resumed, handle),
                "live shared/read loan blocks drop");
        }

        Task.Run(loan.Dispose).GetAwaiter().GetResult();
        loan.Dispose();
        Require(arena.OutstandingReadLoans == 0,
            "off-carrier idempotent read-loan release");

        using var finalTurn = arena.EnterTurn(2001, 3);
        arena.Write(finalTurn, handle, 0, new byte[] { 55 });
        var check = new byte[1];
        arena.Read(finalTurn, handle, 0, check);
        Require(check[0] == 55, "mutation resumes after read loan release");
        arena.ReleasePersistent(finalTurn, handle);
    }


    private static void PairedLoanAndRetirementLeavePeerWritable()
    {
        const int perArena = 192; // 128 persistent + 64 scratch, already slab-aligned.
        var budget = new ActorArenaBudget(2 * perArena);
        using var left = new ActorArena(9101, 1, 128, 64, 4, 2, 2, budget);
        using var right = new ActorArena(9102, 1, 128, 64, 4, 2, 2, budget);
        ActorArenaHandle leftHandle;
        ActorArenaHandle rightHandle;
        using (var turn = left.EnterTurn(9101, 1))
        {
            leftHandle = left.AllocatePersistent(turn, 8);
            left.Write(turn, leftHandle, 0, new byte[] { 111 });
        }
        using (var turn = right.EnterTurn(9102, 1))
        {
            rightHandle = right.AllocatePersistent(turn, 8);
            right.Write(turn, rightHandle, 0, new byte[] { 222 });
        }
        ActorArenaReadLoan loan;
        using (var turn = left.EnterTurn(9101, 1))
        {
            loan = left.BorrowRead(turn, leftHandle);
            ExpectInvalid(() => left.Write(turn, leftHandle, 0, new byte[] { 99 }),
                "A read loan excludes A writes");
            ExpectInvalid(() => left.ReleasePersistent(turn, leftHandle),
                "A read loan excludes A drop");
        }
        try
        {
            using (var turn = right.EnterTurn(9102, 1))
            {
                ExpectInvalid(() => right.Read(turn, leftHandle, 0, new byte[1]),
                    "live foreign A handle cannot be read through B");
                ExpectInvalid(() => right.Write(turn, leftHandle, 0, new byte[] { 99 }),
                    "live foreign A handle cannot be written through B");
                right.Write(turn, rightHandle, 0, new byte[] { 223 });
            }
            Require(!left.Retire() && !left.IsReclaimed,
                "A read loan prevents physical retirement");
            Require(budget.ReservedBytes == 2 * perArena,
                "logical retirement does not refund pinned A or live B");
            using (var turn = right.EnterTurn(9102, 1))
            {
                var value = new byte[1];
                right.Read(turn, rightHandle, 0, value);
                Require(value[0] == 223, "B survives A retirement request");
                right.Write(turn, rightHandle, 0, new byte[] { 224 });
            }
            Task.Run(loan.Dispose).GetAwaiter().GetResult();
            loan.Dispose();
            Require(left.IsReclaimed && budget.ReservedBytes == perArena,
                "last A loan refunds only A exactly once");
            ExpectInvalid(() => left.EnterTurn(9101, 1),
                "reclaimed A cannot admit another turn");
            using (var turn = right.EnterTurn(9102, 1))
            {
                var value = new byte[1];
                right.Read(turn, rightHandle, 0, value);
                Require(value[0] == 224, "B bytes survive A physical reclamation");
                right.Write(turn, rightHandle, 0, new byte[] { 225 });
                right.Read(turn, rightHandle, 0, value);
                Require(value[0] == 225, "B remains writable after A physical reclamation");
            }
            Require(right.Retire() && budget.ReservedBytes == 0,
                "B independently retires and refunds");
        }
        finally
        {
            loan.Dispose();
        }
    }

    private static void LifetimePinDelaysPhysicalReclaim()
    {
        var arena = new ActorArena(
            actorId: 3001, incarnation: 11,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        ActorArenaLifetimePin pin;
        using (var turn = arena.EnterTurn(3001, 11))
        {
            _ = arena.AllocatePersistent(turn, 32);
            pin = arena.AcquireLifetimePin(turn);
        }

        Require(!arena.Retire(), "lifetime pin must delay physical reclaim");
        Require(arena.IsRetired && !arena.IsReclaimed,
            "logical retirement precedes physical reclaim");
        ExpectInvalid(() => arena.EnterTurn(3001, 11),
            "retired arena must reject a new turn");

        Task.Run(pin.Dispose).GetAwaiter().GetResult();
        pin.Dispose();
        Require(arena.IsReclaimed, "last lifetime pin triggers physical reclaim");
        Require(arena.TryReclaim(), "reclaim is idempotent after physical release");
        arena.Dispose();
    }

    private static void AggregateBudgetAdmissionIsNeutral()
    {
        const int reserved = 1280;
        var budget = new ActorArenaBudget(reserved);

        var first = new ActorArena(
            actorId: 3501, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2,
            budget: budget);
        Require(first.ReservedNativeBytes == reserved &&
            budget.ReservedBytes == reserved,
            "arena reserves aggregate native capacity before use");

        ExpectInvalid(() => _ = new ActorArena(
            actorId: 3502, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2,
            budget: budget),
            "aggregate budget denies second arena");
        Require(budget.ReservedBytes == reserved,
            "failed aggregate admission is accounting-neutral");

        Require(first.Retire(), "quiescent arena reclaims immediately");
        Require(budget.ReservedBytes == 0,
            "physical reclaim refunds aggregate arena capacity");
        first.Dispose();

        var replacement = new ActorArena(
            actorId: 3503, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2,
            budget: budget);
        Require(budget.ReservedBytes == reserved,
            "refunded native capacity can be admitted by a new actor");
        replacement.Dispose();
        Require(budget.ReservedBytes == 0,
            "replacement retirement refunds exactly once");

        var tooSmall = new ActorArenaBudget(reserved - 1);
        ExpectInvalid(() => _ = new ActorArena(
            actorId: 3504, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2,
            budget: tooSmall),
            "constructor rejected by aggregate budget");
        Require(tooSmall.ReservedBytes == 0,
            "rejected constructor consumes no aggregate reservation");
    }

    private static void RuntimeBudgetsAlsoChargeProcessLimit()
    {
        long processBefore = ActorArenaBudget.Process.ReservedBytes;
        var tenant = new ActorArenaBudget(2048);
        var arena = new ActorArena(
            actorId: 3601, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2,
            budget: tenant);

        Require(tenant.ReservedBytes == 1280 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore + 1280,
            "tenant arena must charge tenant and process budgets");

        Require(arena.Retire(), "quiescent actor may reclaim immediately");
        arena.Dispose();
        Require(tenant.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
            "physical reclamation refunds both budgets exactly once");
    }

    private static void PersistentRootWithTailTempsDoesNotExhaustArena()
    {
        using var arena = new ActorArena(
            actorId: 9701, incarnation: 1,
            persistentBytes: 128, scratchBytes: 64,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        ActorArenaHandle root;
        using (var turn = arena.EnterTurn(9701, 1))
        {
            root = arena.AllocatePersistent(turn, 8, alignment: 8);
            arena.Write(turn, root, 0, new byte[] { 0x63 });
        }

        for (int i = 0; i < 2048; i++)
        {
            using var turn = arena.EnterTurn(9701, 1);
            var temporary = arena.AllocatePersistent(turn, 64, alignment: 8);
            arena.Write(turn, temporary, 0, new byte[] { 0xCD });
            arena.ReleasePersistent(turn, temporary);

            var check = new byte[1];
            arena.Read(turn, root, 0, check);
            Require(check[0] == 0x63, "persistent root survives transient tail release");
            Require(arena.LiveAllocations == 1 && arena.PersistentLiveBytes == 8,
                "only the persistent root retains actor-owned bytes");
        }

        using (var turn = arena.EnterTurn(9701, 1))
            arena.ReleasePersistent(turn, root);
        Require(arena.LiveAllocations == 0 && arena.PersistentLiveBytes == 0,
            "root finally drops without leaving transient arena allocations");
    }

    // Exhaust all 24 orders of four independently necessary retirement gates.
    // Turn disposal stays on the admitting carrier; external receipts are
    // released on completion workers. This is ordered host coverage, not
    // a proof of all machine-level interleavings.
    private static void AllRetirementGateOrdersPreserveBudget()
    {
        const long charge = 1280;
        var budget = new ActorArenaBudget(charge);
        long processBefore = ActorArenaBudget.Process.ReservedBytes;
        int orders = 0, checkpoints = 0;
        for (int a = 0; a < 4; ++a)
        for (int b = 0; b < 4; ++b)
        for (int c = 0; c < 4; ++c)
        for (int d = 0; d < 4; ++d)
        {
            if (a == b || a == c || a == d || b == c || b == d || c == d)
                continue;
            ulong incarnation = (ulong)orders + 1;
            using var arena = new ActorArena(4010, incarnation, 1024, 256,
                4, 2, 2, budget);
            using var turn = arena.EnterTurn(4010, incarnation);
            var handle = arena.AllocatePersistent(turn, 8);
            using var loan = arena.BorrowRead(turn, handle);
            using var pin = arena.AcquireLifetimePin(turn);
            int completed = 0;
            foreach (int edge in new[] { a, b, c, d })
            {
                switch (edge)
                {
                    case 0:
                        Require(arena.Retire() == (completed == 14),
                            "retire can reclaim only when all other gates are closed");
                        break;
                    case 1: turn.Dispose(); break;
                    case 2:
                        Task.Run(loan.Dispose).WaitAsync(TimeSpan.FromSeconds(5))
                            .GetAwaiter().GetResult();
                        break;
                    case 3:
                        Task.Run(pin.Dispose).WaitAsync(TimeSpan.FromSeconds(5))
                            .GetAwaiter().GetResult();
                        break;
                    default: throw new Exception("unknown retirement edge");
                }
                completed |= 1 << edge;
                bool reclaimed = completed == 15;
                long expected = reclaimed ? 0 : charge;
                Require(arena.IsRetired == ((completed & 1) != 0),
                    "logical seal agrees with retirement edge");
                Require(arena.IsReclaimed == reclaimed &&
                    arena.OutstandingReadLoans == ((completed & 4) == 0 ? 1 : 0) &&
                    arena.OutstandingLifetimePins == ((completed & 8) == 0 ? 1 : 0) &&
                    arena.ReservedNativeBytes == expected &&
                    budget.ReservedBytes == expected &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + expected,
                    "every gate ordering preserves physical lifetime and both charges");
                Require(arena.TryReclaim() == reclaimed,
                    "explicit reclaim agrees with the four-gate oracle");
                ++checkpoints;
            }
            // Repeat genuine terminal receipt operations; none may refund twice.
            turn.Dispose(); loan.Dispose(); pin.Dispose();
            Require(arena.Retire() && arena.TryReclaim() &&
                budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
                "terminal receipt replay is accounting-neutral");
            ++orders;
        }
        Require(orders == 24 && checkpoints == 96, "retirement order coverage");
        Console.WriteLine("ATTO_NET_RETIREMENT_GATE_ORDERS_PASS orders=24 checkpoints=96");
    }

    private static void RetirementSealsAdmissionButAllowsTurnCleanup()
    {
        var arena = new ActorArena(
            actorId: 4001, incarnation: 2,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        using (var turn = arena.EnterTurn(4001, 2))
        {
            var handle = arena.AllocatePersistent(turn, 16);
            arena.Write(turn, handle, 0, new byte[] { 1, 2, 3, 4 });

            Require(!arena.Retire(), "active turn must delay reclaim");
            ExpectInvalid(() => arena.AllocatePersistent(turn, 8),
                "retirement seals new persistent allocation");
            ExpectInvalid(() => arena.AllocateScratch(turn, 8),
                "retirement seals new scratch allocation");
            ExpectInvalid(() => arena.AcquireLifetimePin(turn),
                "retirement seals new lifetime pins");
            ExpectInvalid(() => arena.BorrowRead(turn, handle),
                "retirement seals new read loans");

            var bytes = new byte[4];
            arena.Read(turn, handle, 0, bytes);
            Require(bytes.AsSpan().SequenceEqual(new byte[] { 1, 2, 3, 4 }),
                "existing turn can finish cleanup after logical retirement");
            arena.ReleasePersistent(turn, handle);
        }

        Require(arena.IsReclaimed,
            "turn exit after retirement performs quiescent physical reclaim");
        arena.Dispose();
    }

    private static void CancellationSealsTurnAdmissionWithoutRevokingPins()
    {
        for (int round = 0; round < 64; round++)
        {
            using var arena = new ActorArena(4101, 1, 1024, 256, 8, 4, 4);
            using var sibling = new ActorArena(4102, 1, 1024, 256, 8, 4, 4);
            var turn = arena.EnterTurn(4101, 1);
            var root = arena.AllocatePersistent(turn, 8);
            var scratch = arena.AllocateScratch(turn, 8);
            arena.Write(turn, root, 0, new byte[] { 17 });
            arena.WriteScratch(turn, scratch, 0, new byte[] { 29 });
            var loan = arena.BorrowRead(turn, root);
            var pin = arena.AcquireLifetimePin(turn);
            var siblingTurn = sibling.EnterTurn(4102, 1);
            long reserved = arena.ReservedNativeBytes;
            OnAnotherCarrier(() =>
            {
                Require(turn.RequestCancellation(), "first signal commits");
                Require(!turn.RequestCancellation(), "duplicate signal is inert");
                ExpectInvalid(() => arena.AllocatePersistent(turn, 8), "signal does not transfer carrier authority");
            });
            Require(turn.IsCancellationRequested && !siblingTurn.IsCancellationRequested, "exact turn isolation");
            ExpectInvalid(() => arena.AllocatePersistent(turn, 8), "cancel persistent admission");
            ExpectInvalid(() => arena.AllocateScratch(turn, 8), "cancel scratch admission");
            ExpectInvalid(() => arena.AcquireLifetimePin(turn), "cancel lifetime-pin admission");
            ExpectInvalid(() => arena.BorrowRead(turn, root), "cancel read-loan admission");
            Require(arena.ReservedNativeBytes == reserved &&
                arena.OutstandingReadLoans == 1 && arena.OutstandingLifetimePins == 1,
                "denial preserves existing pins and backing");
            var read = new byte[1];
            arena.Read(turn, root, 0, read);
            Require(read[0] == 17, "existing persistent bytes survive");
            arena.ReadScratch(turn, scratch, 0, read);
            Require(read[0] == 29, "existing scratch bytes survive");
            turn.Dispose();

            var replacement = arena.EnterTurn(4101, 1);
            OnAnotherCarrier(() => Require(!turn.RequestCancellation(), "stale signal denied"));
            Require(!replacement.IsCancellationRequested, "replacement not cancelled");
            var extra = arena.AllocatePersistent(replacement, 8);
            arena.ReleasePersistent(replacement, extra);
            arena.Read(replacement, root, 0, read);
            Require(read[0] == 17, "replacement reads existing root");
            Require(!arena.Retire(), "turn and pins block retirement");
            replacement.Dispose();
            Require(!arena.IsReclaimed, "pins outlive physical turn");
            loan.Dispose();
            Require(!arena.IsReclaimed, "remaining pin blocks reclamation");
            pin.Dispose();
            Require(arena.IsReclaimed && arena.ReservedNativeBytes == 0, "quiescence reclaims");
            var peer = sibling.AllocatePersistent(siblingTurn, 8);
            sibling.Write(siblingTurn, peer, 0, new byte[] { 43 });
            sibling.Read(siblingTurn, peer, 0, read);
            Require(read[0] == 43, "sibling remains writable");
            siblingTurn.Dispose();
            Require(sibling.Retire(), "sibling reclaims independently");
        }
        Console.WriteLine("ARENA_TURN_CANCELLATION_PASS cycles=64");
    }

    private static void LexicalChildCancellationAndExitDebt()
    {
        for (int round = 0; round < 64; round++)
        {
            using var a = new ActorArena(4201, 1, 1024, 256, 8, 4, 4);
            using var b = new ActorArena(4202, 1, 1024, 256, 8, 4, 4);
            using var c = new ActorArena(4203, 1, 1024, 256, 8, 4, 4);
            using var peer = new ActorArena(4204, 1, 1024, 256, 8, 4, 4);
            var root = a.EnterTurn(4201, 1);
            ExpectInvalid(() => b.EnterChildTurn(9999, 1, root), "bad child rolls reservation back");
            Require(root.LiveChildren == 0, "failed child leaked debt");
            OnAnotherCarrier(() => ExpectInvalid(() => b.EnterChildTurn(4202, 1, root),
                "foreign carrier cannot enter lexical child"));
            var child = b.EnterChildTurn(4202, 1, root);
            var leaf = c.EnterChildTurn(4203, 1, child);
            var sibling = peer.EnterTurn(4204, 1);
            var bytes = c.AllocatePersistent(leaf, 8);
            c.Write(leaf, bytes, 0, new byte[] { 29 });
            var pin = c.AcquireLifetimePin(leaf);
            ExpectInvalid(root.Dispose, "parent exit with child denied");
            ExpectInvalid(child.Dispose, "child exit with grandchild denied");
            OnAnotherCarrier(() => Require(root.RequestCancellation(), "root signal commits"));
            Require(child.IsCancellationRequested && leaf.IsCancellationRequested &&
                !sibling.IsCancellationRequested, "ancestor isolation");
            ExpectInvalid(() => c.AllocatePersistent(leaf, 8), "cancelled leaf admission denied");
            ExpectInvalid(() => c.AcquireLifetimePin(leaf), "cancelled leaf pin denied");
            var read = new byte[1];
            c.Read(leaf, bytes, 0, read);
            Require(read[0] == 29, "existing leaf bytes preserved");
            Require(!c.Retire(), "leaf pin prevents reclaim");
            leaf.Dispose();
            leaf.Dispose();
            Require(child.LiveChildren == 0 && !c.IsReclaimed, "exact return and pin retention");
            pin.Dispose();
            Require(c.IsReclaimed, "quiescent leaf reclaim");
            child.Dispose();
            Require(root.LiveChildren == 0, "child return");
            ExpectInvalid(() => b.EnterChildTurn(4202, 1, root), "cancelled root denies late child");
            root.Dispose();
            Require(!root.RequestCancellation() && !child.RequestCancellation(), "terminal handles");
            var fresh = b.EnterTurn(4202, 1);
            Require(!fresh.IsCancellationRequested, "independent replacement");
            var h = b.AllocatePersistent(fresh, 8);
            b.ReleasePersistent(fresh, h);
            fresh.Dispose();
            sibling.Dispose();
            Require(a.Retire() && b.Retire() && peer.Retire(), "all arenas reclaimed");
        }
        Console.WriteLine("ARENA_LEXICAL_CHILD_CANCELLATION_PASS cycles=64");
    }

    private static void LexicalDepthBoundaryAndPinnedRetirement()
    {
        const int depth = 64;
        const int charge = 1280;
        for (int round = 0; round < 4; round++)
        {
            var budget = new ActorArenaBudget((depth + 1L) * charge);
            long processBefore = ActorArenaBudget.Process.ReservedBytes;
            var arenas = new ActorArena[depth + 1];
            var turns = new ActorArenaTurn[depth];
            for (int i = 0; i <= depth; i++)
                arenas[i] = new ActorArena((ulong)(4300 + i), 1, 1024, 256, 4, 4, 2, budget);

            turns[0] = arenas[0].EnterTurn(4300, 1);
            for (int i = 1; i < depth; i++)
                turns[i] = arenas[i].EnterChildTurn((ulong)(4300 + i), 1, turns[i - 1]);
            Require(turns[depth - 1].Signal.Depth == depth, "exact lexical depth boundary");
            ExpectInvalid(() => arenas[depth].EnterChildTurn((ulong)(4300 + depth), 1, turns[depth - 1]),
                "depth overflow rejected without parent debt");
            Require(turns[depth - 1].LiveChildren == 0, "depth rejection preserves debt");
            // A failed nested admission must not consume the independent destination.
            using (var independent = arenas[depth].EnterTurn((ulong)(4300 + depth), 1))
                Require(!independent.IsCancellationRequested, "destination remains independent");
            Require(arenas[depth].Retire(), "unused destination reclaimed");

            var leaf = arenas[depth - 1];
            var leafTurn = turns[depth - 1];
            var root = leaf.AllocatePersistent(leafTurn, 8);
            leaf.Write(leafTurn, root, 0, new byte[] { 91 });
            var pins = new ActorArenaLifetimePin[4];
            for (int i = 0; i < pins.Length; i++)
                pins[i] = leaf.AcquireLifetimePin(leafTurn);
            ExpectInvalid(() => leaf.AcquireLifetimePin(leafTurn), "pin quota remains bounded");

            OnAnotherCarrier(() => Require(turns[0].RequestCancellation(), "root cancellation commits"));
            for (int i = 0; i < depth; i++)
            {
                int index = i;
                Require(turns[i].IsCancellationRequested, "ancestor cancellation reaches every lexical depth");
                ExpectInvalid(() => arenas[index].AcquireLifetimePin(turns[index]), "cancelled descendant pin denied");
                Require(!arenas[i].Retire(), "active turn prevents physical reclaim");
                if (i != depth - 1)
                    ExpectInvalid(turns[i].Dispose, "parent cannot exit before child");
            }
            byte[] read = new byte[1];
            leaf.Read(leafTurn, root, 0, read);
            Require(read[0] == 91, "existing bytes survive cancellation and logical retirement");

            for (int i = depth - 1; i >= 0; i--)
            {
                turns[i].Dispose();
                turns[i].Dispose();
                Require(!turns[i].RequestCancellation(), "exited turn cannot signal replacement");
                if (i > 0)
                    Require(turns[i - 1].LiveChildren == 0, "child debt returned exactly once");
                Require(arenas[i].IsReclaimed == (i != depth - 1), "leaf pins alone retain backing");
                long expected = (i + (i == depth - 1 ? 0 : 1L)) * charge;
                // The leaf retains one charge until its last pin; all unexited ancestors retain theirs.
                if (i == depth - 1) expected = depth * (long)charge;
                Require(budget.ReservedBytes == expected &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + expected,
                    "exact tenant and process charges through reverse exit");
            }
            for (int k = 0; k < pins.Length; k++)
            {
                int i = (round + k) % pins.Length;
                OnAnotherCarrier(() => { pins[i].Dispose(); pins[i].Dispose(); });
                long expected = k == pins.Length - 1 ? 0 : charge;
                Require(leaf.OutstandingLifetimePins == pins.Length - 1 - k &&
                    leaf.IsReclaimed == (expected == 0) &&
                    leaf.ReservedNativeBytes == expected &&
                    budget.ReservedBytes == expected &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + expected,
                    "last pin alone completes physical reclaim and exact refund");
            }
            foreach (var arena in arenas)
                Require(arena.Retire() && arena.TryReclaim(), "terminal reclaim remains idempotent");
        }
        Console.WriteLine("ARENA_LEXICAL_DEPTH_PIN_RETIREMENT_PASS rounds=4 depth=64 pins=4");
    }

    private static void LexicalCancellationAdmissionRace()
    {
        int accepted = 0, denied = 0;
        for (int round = 0; round < 128; round++)
        {
            using var rootArena = new ActorArena(4401, 1, 1024, 256, 4, 2, 2);
            using var childArena = new ActorArena(4402, 1, 1024, 256, 4, 2, 2);
            using var leafArena = new ActorArena(4403, 1, 1024, 256, 4, 2, 2);
            using var root = rootArena.EnterTurn(4401, 1);
            using var child = childArena.EnterChildTurn(4402, 1, root);
            using var barrier = new Barrier(2);
            bool signalled = false;
            Exception? signalError = null;
            var worker = new Thread(() =>
            {
                try
                {
                    if (!barrier.SignalAndWait(TimeSpan.FromSeconds(5)))
                        throw new TimeoutException("signal barrier");
                    signalled = root.RequestCancellation();
                }
                catch (Exception error) { signalError = error; }
            }) { IsBackground = true };
            worker.Start();
            ActorArenaTurn? leaf = null;
            try
            {
                Require(barrier.SignalAndWait(TimeSpan.FromSeconds(5)), "admission barrier");
                try { leaf = leafArena.EnterChildTurn(4403, 1, child); }
                catch (InvalidOperationException) { }
            }
            finally
            {
                Require(worker.Join(TimeSpan.FromSeconds(10)), "cancellation worker completes");
            }
            if (signalError is not null)
                System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(signalError).Throw();
            Require(signalled && child.IsCancellationRequested, "ancestor signal visible after join");
            if (leaf is not null)
            {
                accepted++;
                Require(child.LiveChildren == 1 && leaf.IsCancellationRequested,
                    "racing accepted child retains debt and inherits cancellation");
                ExpectInvalid(child.Dispose, "accepted child blocks parent exit");
                ExpectInvalid(() => leafArena.AcquireLifetimePin(leaf), "cancelled leaf cannot admit pin");
                leaf.Dispose();
                leaf.Dispose();
            }
            else { denied++; }
            Require(child.LiveChildren == 0, "no missing or duplicated child debt");
            ExpectInvalid(() => leafArena.EnterChildTurn(4403, 1, child),
                "admission after completed cancellation denied");
            Require(child.LiveChildren == 0, "post-cancellation rejection is neutral");
            child.Dispose();
            Require(root.LiveChildren == 0, "root debt returned exactly once");
            root.Dispose();
            Require(rootArena.Retire() && childArena.Retire() && leafArena.Retire(),
                "race leaves no physical retirement obligation");
        }
        Require(accepted + denied == 128, "all races accounted");
        Console.WriteLine($"ARENA_LEXICAL_CANCEL_ADMISSION_RACE_PASS accepted={accepted} denied={denied}");
    }

    private static void ChildCancellationRacePreservesParentAndSibling()
    {
        for (int round = 0; round < 64; round++)
        {
            using var a = new ActorArena(4501, 1, 1024, 256, 8, 4, 4);
            using var b = new ActorArena(4502, 1, 1024, 256, 8, 4, 4);
            using var c = new ActorArena(4503, 1, 1024, 256, 8, 4, 4);
            using var root = a.EnterTurn(4501, 1);
            using var child = b.EnterChildTurn(4502, 1, root);
            using var leaf = c.EnterChildTurn(4503, 1, child);
            var payload = c.AllocatePersistent(leaf, 8);
            c.Write(leaf, payload, 0, new byte[] { 29 });
            using var pin = c.AcquireLifetimePin(leaf);
            using var gate = new Barrier(4);
            var tasks = new Task<bool>[4];
            for (int i = 0; i < tasks.Length; i++)
                tasks[i] = Task.Factory.StartNew(() =>
                {
                    if (!gate.SignalAndWait(TimeSpan.FromSeconds(5)))
                        throw new TimeoutException("child cancellation barrier");
                    return child.RequestCancellation();
                }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
            Require(Task.WaitAll(tasks, TimeSpan.FromSeconds(10)), "child signal workers finish");
            Require(tasks.Count(t => t.Result) == 1, "exactly one child cancellation commits");
            Require(child.IsCancellationRequested && leaf.IsCancellationRequested &&
                !root.IsCancellationRequested, "child cancellation does not seal parent");
            ExpectInvalid(() => c.AcquireLifetimePin(leaf), "cancelled leaf cannot admit pin");
            var read = new byte[1];
            c.Read(leaf, payload, 0, read);
            Require(read[0] == 29, "existing pinned payload survives signal");
            leaf.Dispose();
            Require(child.LiveChildren == 0, "leaf debt returned");
            child.Dispose();
            Require(root.LiveChildren == 0, "child debt returned");
            using var sibling = b.EnterChildTurn(4502, 1, root);
            Require(!sibling.IsCancellationRequested && !child.RequestCancellation(),
                "fresh sibling is isolated from old signal");
            var fresh = b.AllocatePersistent(sibling, 8);
            b.ReleasePersistent(sibling, fresh);
            sibling.Dispose();
            root.Dispose();
            Require(!c.Retire(), "outstanding leaf pin retains backing");
            pin.Dispose();
            Require(c.IsReclaimed && a.Retire() && b.Retire(), "all arenas reclaim");
        }
        Console.WriteLine("ARENA_CHILD_SIGNAL_RACE_PASS cycles=64 competing_signals=256");
    }

    private static void CrossArenaAuthorityAndGenerationFences()
    {
        using var left = new ActorArena(
            actorId: 5001, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 128,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);
        using var right = new ActorArena(
            actorId: 5001, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 128,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        ActorArenaHandle stale;
        using (var leftTurn = left.EnterTurn(5001, 1))
        {
            stale = left.AllocatePersistent(leftTurn, 8);
            left.Write(leftTurn, stale, 0,
                new byte[] { 7, 7, 7, 7, 7, 7, 7, 7 });
            left.ReleasePersistent(leftTurn, stale);

            var replacement = left.AllocatePersistent(leftTurn, 8);
            var zeroed = new byte[8];
            left.Read(leftTurn, replacement, 0, zeroed);
            Require(zeroed.All(static b => b == 0),
                "reused persistent capacity is scrubbed");

            ExpectInvalid(() =>
            {
                var value = new byte[1];
                left.Read(leftTurn, stale, 0, value);
            }, "stale generation replay");

            left.ReleasePersistent(leftTurn, replacement);
        }

        using var rightTurn = right.EnterTurn(5001, 1);
        ExpectInvalid(() =>
        {
            var value = new byte[1];
            right.Read(rightTurn, stale, 0, value);
        }, "same numeric actor identity cannot cross arena authority");
    }


    private static void ForgedMetadataCannotAcquireMemoryAuthority()
    {
        using var arena = new ActorArena(
            actorId: 6001, incarnation: 2,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        using (var turn = arena.EnterTurn(6001, 2))
        {
            var persistent = arena.AllocatePersistent(turn, 8);
            var scratch = arena.AllocateScratch(turn, 8);
            arena.Write(turn, persistent, 0, new byte[] { 0x51 });
            arena.WriteScratch(turn, scratch, 0, new byte[] { 0xA3 });

            // Clones preserve *all* private numeric metadata, including the
            // arena Guid. They must not be accepted as independently issued
            // authority. This is defense in depth for trusted host boundaries.
            var forgedPersistent = CloneWithoutIssuance(persistent);
            var forgedScratch = CloneWithoutIssuance(scratch);
            Require(!ReferenceEquals(persistent, forgedPersistent) &&
                    !ReferenceEquals(scratch, forgedScratch),
                "reflection created separate matching-metadata objects");

            ExpectInvalid(() => arena.Read(turn, forgedPersistent, 0, new byte[1]),
                "reconstructed persistent capability read");
            ExpectInvalid(() => arena.Write(turn, forgedPersistent, 0, new byte[] { 1 }),
                "reconstructed persistent capability write");
            ExpectInvalid(() => arena.ReleasePersistent(turn, forgedPersistent),
                "reconstructed persistent capability drop");
            ExpectInvalid(() => arena.BorrowRead(turn, forgedPersistent),
                "reconstructed persistent capability borrow");

            ExpectInvalid(() => arena.ReadScratch(turn, forgedScratch, 0, new byte[1]),
                "reconstructed scratch capability read");
            ExpectInvalid(() => arena.WriteScratch(turn, forgedScratch, 0, new byte[] { 1 }),
                "reconstructed scratch capability write");

            byte[] read = new byte[1];
            arena.Read(turn, persistent, 0, read);
            Require(read[0] == 0x51, "original persistent capability remains valid");
            arena.ReadScratch(turn, scratch, 0, read);
            Require(read[0] == 0xA3, "original scratch capability remains valid");
            arena.ReleasePersistent(turn, persistent);
            Require(arena.LiveAllocations == 0 && arena.PersistentLiveBytes == 0,
                "forgery rejection does not corrupt arena accounting");
        }
    }


    private static void ActiveTurnRequiresExactTokenAndCarrier()
    {
        using var arena = new ActorArena(
            actorId: 7001, incarnation: 9,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        var turn = arena.EnterTurn(7001, 9);
        var persistent = arena.AllocatePersistent(turn, 8);
        arena.Write(turn, persistent, 0, new byte[] { 0x54 });

        var forgedTurn = CloneWithoutIssuance(turn);
        ExpectInvalid(() => arena.Read(forgedTurn, persistent, 0, new byte[1]),
            "metadata-equivalent turn cannot read actor memory");
        ExpectInvalid(forgedTurn.Dispose,
            "metadata-equivalent turn cannot end the issued physical turn");

        OnAnotherCarrier(() =>
        {
            ExpectInvalid(() => arena.Read(turn, persistent, 0, new byte[1]),
                "stolen turn cannot read bytes on a second carrier");
            ExpectInvalid(() => arena.AllocateScratch(turn, 8),
                "stolen turn cannot allocate scratch on a second carrier");
            ExpectInvalid(turn.Dispose,
                "off-carrier Dispose cannot close the physical turn");
        });

        var check = new byte[1];
        arena.Read(turn, persistent, 0, check);
        Require(check[0] == 0x54, "off-carrier denial preserves owner turn");
        ExpectInvalid(() => arena.EnterTurn(7001, 9),
            "off-carrier Dispose must not prematurely release the live turn");

        turn.Dispose();
        // Idempotent release of an already-closed turn is safe on other carriers.
        OnAnotherCarrier(turn.Dispose);

        OnAnotherCarrier(() =>
        {
            using var migrated = arena.EnterTurn(7001, 9);
            var bytes = new byte[1];
            arena.Read(migrated, persistent, 0, bytes);
            Require(bytes[0] == 0x54, "fresh physical turn can migrate carriers");
            arena.ReleasePersistent(migrated, persistent);
        });
    }

    private static void OnAnotherCarrier(Action action)
    {
        // Task.Run followed by a synchronous wait may inline on the waiting
        // pool thread. These checks require a genuinely different carrier.
        int owner = Environment.CurrentManagedThreadId;
        Exception? failure = null;
        var worker = new Thread(() =>
        {
            try
            {
                Require(Environment.CurrentManagedThreadId != owner,
                    "cross-carrier fixture must use a distinct physical thread");
                action();
            }
            catch (Exception error) { failure = error; }
        }) { IsBackground = true };
        worker.Start();
        Require(worker.Join(TimeSpan.FromSeconds(10)), "cross-carrier fixture timed out");
        if (failure is not null)
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(failure).Throw();
    }

    private static void ForgedLoanAndPinCannotPrematurelyReclaim()
    {
        using var arena = new ActorArena(
            actorId: 8001, incarnation: 1,
            persistentBytes: 1024, scratchBytes: 256,
            maxAllocations: 4, maxLifetimePins: 2, maxReadLoans: 2);

        ActorArenaReadLoan loan;
        ActorArenaLifetimePin pin;
        ActorArenaHandle handle;
        using (var turn = arena.EnterTurn(8001, 1))
        {
            handle = arena.AllocatePersistent(turn, 8);
            loan = arena.BorrowRead(turn, handle);
            pin = arena.AcquireLifetimePin(turn);
            var fakeLoan = CloneWithoutIssuance(loan);
            var fakePin = CloneWithoutIssuance(pin);

            ExpectInvalid(fakeLoan.Dispose,
                "metadata-equivalent read loan cannot release a legitimate loan");
            ExpectInvalid(fakePin.Dispose,
                "metadata-equivalent lifetime pin cannot release a legitimate pin");
            Require(arena.OutstandingReadLoans == 1 &&
                    arena.OutstandingLifetimePins == 1,
                "forged release must leave both lifetime counters unchanged");
            ExpectInvalid(() => arena.Write(turn, handle, 0, new byte[] { 7 }),
                "legitimate read loan still blocks mutation after forged release");
            ExpectInvalid(() => arena.ReleasePersistent(turn, handle),
                "legitimate read loan still blocks drop after forged release");
        }

        Require(!arena.Retire(), "legitimate loan and pin delay retired arena reclaim");
        Task.Run(loan.Dispose).GetAwaiter().GetResult();
        Require(!arena.IsReclaimed &&
                arena.OutstandingReadLoans == 0 &&
                arena.OutstandingLifetimePins == 1,
            "live pin alone still delays native reclamation");

        Task.Run(pin.Dispose).GetAwaiter().GetResult();
        Require(arena.IsReclaimed, "last legitimate pin completes native reclamation");
        loan.Dispose();
        pin.Dispose();
    }

    private static T CloneWithoutIssuance<T>(T issued) where T : class
    {
        MethodInfo? clone = typeof(object).GetMethod(
            "MemberwiseClone", BindingFlags.Instance | BindingFlags.NonPublic);
        if (clone is null)
            throw new Exception("Reflection clone regression setup unavailable");
        return (T)(clone.Invoke(issued, null) ??
            throw new Exception("Reflection clone regression setup returned null"));
    }

    private static void ExpectInvalid(Action action, string scenario)
    {
        try
        {
            action();
        }
        catch (InvalidOperationException)
        {
            return;
        }

        throw new Exception("Actor arena unexpectedly admitted: " + scenario);
    }

    private static void Require(bool condition, string scenario)
    {
        if (!condition)
            throw new Exception("Actor arena regression: " + scenario);
    }
}


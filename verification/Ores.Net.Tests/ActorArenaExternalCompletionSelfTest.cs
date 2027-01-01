using System;
using System.Threading;
using System.Threading.Tasks;
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using Ores.Net.Runtime;

// Same exact regression executes in CoreCLR and standalone NativeAOT.
internal static class ActorArenaExternalCompletionSelfTest
{
    public static void Run()
    {
        // A completion is a physical lifetime receipt, not a resumed turn.
        for (int outcome = 0; outcome < 3; ++outcome)
        {
            using var arena = new ActorArena(3002, (ulong)outcome + 1, 1024, 256, 4, 1, 2);
            using var sibling = new ActorArena(3003, 1, 1024, 256, 4, 1, 2);
            var source = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> completion;
            int starts = 0;
            ActorArenaTurn stale;
            using (var turn = arena.EnterTurn(3002, (ulong)outcome + 1))
            {
                stale = turn;
                completion = arena.TrackExternalCompletion<int>(turn, () =>
                {
                    ++starts;
                    Require(arena.OutstandingLifetimePins == 1, "pin must precede external start");
                    return source.Task;
                });
                ExpectInvalid(() => arena.TrackExternalCompletion(turn, () =>
                {
                    ++starts;
                    return Task.CompletedTask;
                }), "quota rejection must precede external start");
                Require(starts == 1 && !completion.IsCompleted, "only admitted factory starts");
            }
            Require(!arena.Retire(), "pending physical completion delays reclaim");
            ExpectInvalid(() => arena.TrackExternalCompletion(stale, () =>
            {
                ++starts;
                return Task.CompletedTask;
            }), "retired/stale turn cannot start external work");
            using (var peer = sibling.EnterTurn(3003, 1))
            {
                var value = sibling.AllocatePersistent(peer, 8);
                sibling.Write(peer, value, 0, new byte[] { 42 });
                var bytes = new byte[1];
                sibling.Read(peer, value, 0, bytes);
                Require(bytes[0] == 42, "sibling stays live during retirement");
            }
            var fault = new ApplicationException("external fault");
            using var cts = new CancellationTokenSource();
            cts.Cancel();
            Task.Run(() =>
            {
                if (outcome == 0) source.SetResult(42);
                else if (outcome == 1) source.SetException(fault);
                else source.SetCanceled(cts.Token);
            }).GetAwaiter().GetResult();
            try
            {
                int result = completion.GetAwaiter().GetResult();
                Require(outcome == 0 && result == 42, "success value preserved");
            }
            catch (ApplicationException error)
            {
                Require(outcome == 1 && ReferenceEquals(error, fault), "original fault preserved");
            }
            catch (OperationCanceledException error)
            {
                Require(outcome == 2 && error.CancellationToken == cts.Token, "cancellation preserved");
            }
            Require(arena.IsReclaimed && arena.OutstandingLifetimePins == 0 && starts == 1,
                "completion releases exactly once before the observer returns");
        }

        using var immediate = new ActorArena(3004, 1, 1024, 256, 4, 1, 2);
        using (var turn = immediate.EnterTurn(3004, 1))
        {
            immediate.TrackExternalCompletion(turn, () => Task.CompletedTask).GetAwaiter().GetResult();
            Require(immediate.OutstandingLifetimePins == 0, "completed non-generic task releases pin");
            Require(immediate.TrackExternalCompletion<int>(turn, () => Task.FromResult(42))
                .GetAwaiter().GetResult() == 42, "completed generic task preserves value");
            ExpectInvalid(() => immediate.TrackExternalCompletion(turn, () =>
                throw new InvalidOperationException("start fault")), "synchronous start fault propagates");
            Require(immediate.OutstandingLifetimePins == 0, "synchronous start fault refunds pin");
            ExpectInvalid(() => immediate.TrackExternalCompletion(turn, () => null!),
                "null completion cannot strand a pin");
            Require(immediate.OutstandingLifetimePins == 0, "null completion refunds pin");
        }
        Require(immediate.Retire(), "no leaked pins after immediate and rejected operations");
        ConcurrentPhysicalCompletionQuiescence();
        RacePhysicalOwnersAndRetirement();
        OverlappingIncarnationsAndDuplicateRelease();
        OverlappingFaultAndCancellation();
        PhysicalPipeCompletionAfterObserverCancellation();
        TwoPhysicalPipeReceiptsWithCancellation();
        ActorTerminationWaitsForSocketSettlement();
        Console.WriteLine("ATTO_NET_EXTERNAL_COMPLETION_PIN_BEFORE_START_PASS");
    }


    // Port the unique multi-owner case from stacked #137 onto the current
    // arena's issued lifetime-pin API. Check both completion orders and keep
    // the process/tenant charge until the final physical owner settles.
    private static void ConcurrentPhysicalCompletionQuiescence()
    {
        for (int order = 0; order < 2; order++)
        {
            var budget = new ActorArenaBudget(1280);
            long processBefore = ActorArenaBudget.Process.ReservedBytes;
            using var arena = new ActorArena(3010, (ulong)order + 1, 1024, 256,
                4, 2, 2, budget);
            var cancelled = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            var faulted = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> cancelReceipt, faultReceipt;
            int starts = 0;
            using (var turn = arena.EnterTurn(3010, (ulong)order + 1))
            {
                cancelReceipt = arena.TrackExternalCompletion<int>(turn, () =>
                {
                    Require(arena.OutstandingLifetimePins == 1, "first factory must be pinned");
                    starts++;
                    return cancelled.Task;
                });
                faultReceipt = arena.TrackExternalCompletion<int>(turn, () =>
                {
                    Require(arena.OutstandingLifetimePins == 2, "second factory must be independently pinned");
                    starts++;
                    return faulted.Task;
                });
                ExpectInvalid(() => arena.TrackExternalCompletion(turn, () =>
                {
                    starts++;
                    return Task.CompletedTask;
                }), "third factory exceeds two-pin quota");
                Require(starts == 2 && arena.OutstandingLifetimePins == 2,
                    "denied start must not change either receipt");
            }
            Require(!arena.Retire() && arena.IsRetired && !arena.IsReclaimed,
                "logical retirement must wait for both physical owners");
            var fault = new ApplicationException("second physical owner failed");
            using var cts = new CancellationTokenSource();
            cts.Cancel();

            void CancelOwner()
            {
                Task.Run(() => cancelled.SetCanceled(cts.Token))
                    .WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                try
                {
                    cancelReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                    throw new Exception("cancelled owner unexpectedly succeeded");
                }
                catch (OperationCanceledException error) when (error.CancellationToken == cts.Token) { }
            }

            void FaultOwner()
            {
                Task.Run(() => faulted.SetException(fault))
                    .WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                try
                {
                    faultReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                    throw new Exception("faulted owner unexpectedly succeeded");
                }
                catch (ApplicationException error) when (ReferenceEquals(error, fault)) { }
            }

            if (order == 0) CancelOwner(); else FaultOwner();
            Require(!arena.IsReclaimed && arena.OutstandingLifetimePins == 1 &&
                arena.ReservedNativeBytes == 1280 && budget.ReservedBytes == 1280 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore + 1280,
                "first terminal receipt cannot refund the remaining owner's storage");
            if (order == 0) FaultOwner(); else CancelOwner();
            Require(arena.IsReclaimed && arena.OutstandingLifetimePins == 0 &&
                arena.ReservedNativeBytes == 0 && budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
                "final terminal receipt must reclaim and refund exactly once");
            Require(arena.Retire() && budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
                "repeated retirement cannot refund again");
        }
        Console.WriteLine("ATTO_NET_MULTI_EXTERNAL_COMPLETION_QUIESCENCE_PASS");
    }

    // Unlike the two ordered terminal-path checks, run the actual physical
    // owners and retirement concurrently. A third, deliberately withheld pin
    // proves storage remains charged after both racing callbacks settle.
    private static void RacePhysicalOwnersAndRetirement()
    {
        var budget = new ActorArenaBudget(1280);
        long processBefore = ActorArenaBudget.Process.ReservedBytes;
        for (int cycle = 0; cycle < 1024; ++cycle)
        {
            ulong incarnation = (ulong)cycle + 1;
            using var arena = new ActorArena(3011, incarnation, 1024, 256,
                4, 3, 2, budget);
            var left = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            var right = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> leftReceipt, rightReceipt;
            ActorArenaLifetimePin withheld;
            using (var turn = arena.EnterTurn(3011, incarnation))
            {
                leftReceipt = arena.TrackExternalCompletion<int>(turn, () => left.Task);
                rightReceipt = arena.TrackExternalCompletion<int>(turn, () => right.Task);
                withheld = arena.AcquireLifetimePin(turn);
                Require(arena.OutstandingLifetimePins == 3, "three physical owners charged");
            }
            using (withheld)
            {
                using var go = new ManualResetEventSlim(false);
                var completeLeft = Task.Run(() => { go.Wait(); left.SetResult(41); });
                var completeRight = Task.Run(() => { go.Wait(); right.SetResult(42); });
                var retire = Task.Run(() =>
                {
                    go.Wait();
                    Require(!arena.Retire(), "withheld owner prevents concurrent retirement");
                });
                go.Set();
                Task.WhenAll(completeLeft, completeRight, retire)
                    .WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult();
                var results = Task.WhenAll(leftReceipt, rightReceipt)
                    .WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult();
                Require(results[0] == 41 && results[1] == 42, "racing receipts preserve values");
                Require(arena.IsRetired && !arena.IsReclaimed &&
                    arena.OutstandingLifetimePins == 1 && budget.ReservedBytes == 1280 &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + 1280,
                    "racing owners cannot release the withheld physical credit");
            }
            Require(arena.IsReclaimed && arena.OutstandingLifetimePins == 0 &&
                arena.ReservedNativeBytes == 0 && budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == processBefore,
                "last physical owner releases the full charge exactly once");
            Require(arena.Retire() && budget.ReservedBytes == 0,
                "retirement retry remains idempotent");
        }
        Console.WriteLine("ATTO_NET_CONCURRENT_OWNER_RETIREMENT_PASS cycles=1024");
    }

    // A stale completion must settle its issuing arena, not the newest
    // incarnation of the same logical actor. Race disposal of one pin object
    // from two carriers while a second independently issued owner survives.
    private static void OverlappingIncarnationsAndDuplicateRelease()
    {
        const int bytes = 1280;
        var budget = new ActorArenaBudget(2 * bytes);
        long processBefore = ActorArenaBudget.Process.ReservedBytes;
        for (int cycle = 0; cycle < 64; ++cycle)
        {
            ulong firstIncarnation = (ulong)(2 * cycle + 1);
            ulong secondIncarnation = firstIncarnation + 1;
            using var first = new ActorArena(3012, firstIncarnation, 1024, 256,
                4, 2, 2, budget);
            var firstDone = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            ActorArenaLifetimePin shared;
            Task<int> firstReceipt;
            using (var turn = first.EnterTurn(3012, firstIncarnation))
            {
                firstReceipt = first.TrackExternalCompletion<int>(turn, () => firstDone.Task);
                shared = first.AcquireLifetimePin(turn);
            }
            using (shared)
            {
                Require(!first.Retire() && first.OutstandingLifetimePins == 2,
                    "retired incarnation retains both physical owners");
                using var second = new ActorArena(3012, secondIncarnation, 1024, 256,
                    4, 1, 2, budget);
                var secondDone = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
                Task<int> secondReceipt;
                using (var turn = second.EnterTurn(3012, secondIncarnation))
                    secondReceipt = second.TrackExternalCompletion<int>(turn, () => secondDone.Task);
                Require(!second.Retire() && budget.ReservedBytes == 2 * bytes &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + 2 * bytes,
                    "overlapping incarnations retain independent reservations");

                using var go = new ManualResetEventSlim(false);
                var releaseA = Task.Run(() =>
                {
                    Require(go.Wait(TimeSpan.FromSeconds(5)), "duplicate release A barrier");
                    shared.Dispose();
                });
                var releaseB = Task.Run(() =>
                {
                    Require(go.Wait(TimeSpan.FromSeconds(5)), "duplicate release B barrier");
                    shared.Dispose();
                });
                go.Set();
                Task.WhenAll(releaseA, releaseB).WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult();
                Require(first.OutstandingLifetimePins == 1 && second.OutstandingLifetimePins == 1 &&
                    !first.IsReclaimed && !second.IsReclaimed && budget.ReservedBytes == 2 * bytes &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore + 2 * bytes,
                    "duplicate release cannot consume another pin or incarnation");

                if ((cycle & 1) == 0)
                {
                    firstDone.SetResult(41);
                    Require(firstReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 41,
                        "old receipt value");
                    Require(first.IsReclaimed && first.OutstandingLifetimePins == 0 &&
                        !second.IsReclaimed && second.OutstandingLifetimePins == 1 &&
                        !secondReceipt.IsCompleted && budget.ReservedBytes == bytes &&
                        ActorArenaBudget.Process.ReservedBytes == processBefore + bytes,
                        "old completion cannot reclaim replacement");
                    secondDone.SetResult(42);
                    Require(secondReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 42,
                        "replacement receipt value");
                }
                else
                {
                    secondDone.SetResult(42);
                    Require(secondReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 42,
                        "replacement receipt value");
                    Require(second.IsReclaimed && second.OutstandingLifetimePins == 0 &&
                        !first.IsReclaimed && first.OutstandingLifetimePins == 1 &&
                        !firstReceipt.IsCompleted && budget.ReservedBytes == bytes &&
                        ActorArenaBudget.Process.ReservedBytes == processBefore + bytes,
                        "replacement completion cannot reclaim old incarnation");
                    firstDone.SetResult(41);
                    Require(firstReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 41,
                        "old receipt value");
                }
                shared.Dispose();
                Require(first.IsReclaimed && second.IsReclaimed &&
                    first.OutstandingLifetimePins == 0 && second.OutstandingLifetimePins == 0 &&
                    first.ReservedNativeBytes == 0 && second.ReservedNativeBytes == 0 &&
                    budget.ReservedBytes == 0 &&
                    ActorArenaBudget.Process.ReservedBytes == processBefore,
                    "both incarnations refund exactly once");
                Require(first.Retire() && second.Retire() &&
                    budget.ReservedBytes == 0 && ActorArenaBudget.Process.ReservedBytes == processBefore,
                    "retirement retries cannot double-refund");
            }
        }
        Console.WriteLine("ATTO_NET_OVERLAPPING_INCARNATION_COMPLETION_PASS cycles=64");
    }


    private static void OverlappingFaultAndCancellation()
    {
        const int bytes = 1280;
        var budget = new ActorArenaBudget(2 * bytes);
        long baseline = ActorArenaBudget.Process.ReservedBytes;
        for (int i = 0; i < 64; ++i)
        {
            ulong epoch = (ulong)(2 * i + 1);
            using var old = new ActorArena(3013, epoch, 1024, 256, 4, 1, 2, budget);
            var faulted = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> faultReceipt;
            using (var turn = old.EnterTurn(3013, epoch))
                faultReceipt = old.TrackExternalCompletion<int>(turn, () => faulted.Task);
            Require(!old.Retire(), "old fault owner retained");
            using var replacement = new ActorArena(3013, epoch + 1, 1024, 256, 4, 1, 2, budget);
            var cancelled = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> cancelReceipt;
            using (var turn = replacement.EnterTurn(3013, epoch + 1))
                cancelReceipt = replacement.TrackExternalCompletion<int>(turn, () => cancelled.Task);
            Require(!replacement.Retire(), "replacement cancellation owner retained");
            var fault = new ApplicationException("old physical owner fault");
            using var cts = new CancellationTokenSource();
            cts.Cancel();
            void SettleFault()
            {
                Task.Run(() => faulted.SetException(fault)).WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                try { faultReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult(); }
                catch (ApplicationException e) when (ReferenceEquals(e, fault)) { return; }
                throw new Exception("fault identity not preserved");
            }
            void SettleCancel()
            {
                Task.Run(() => cancelled.SetCanceled(cts.Token)).WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                try { cancelReceipt.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult(); }
                catch (OperationCanceledException e) when (e.CancellationToken == cts.Token) { return; }
                throw new Exception("cancellation token not preserved");
            }
            if ((i & 1) == 0) SettleFault(); else SettleCancel();
            var first = (i & 1) == 0 ? old : replacement;
            var second = (i & 1) == 0 ? replacement : old;
            Require(first.IsReclaimed && first.OutstandingLifetimePins == 0 &&
                !second.IsReclaimed && second.OutstandingLifetimePins == 1 &&
                budget.ReservedBytes == bytes && ActorArenaBudget.Process.ReservedBytes == baseline + bytes,
                "only the correct incarnation may refund its physical ownership");
            if ((i & 1) == 0) SettleCancel(); else SettleFault();
            Require(old.IsReclaimed && replacement.IsReclaimed &&
                budget.ReservedBytes == 0 && ActorArenaBudget.Process.ReservedBytes == baseline,
                "both fault and cancel must refund precisely once");
            Require(old.Retire() && replacement.Retire() && budget.ReservedBytes == 0,
                "repeated retirement preserves accounting");
        }
        Console.WriteLine("ATTO_NET_OVERLAPPING_FAULT_CANCEL_PASS cycles=64");
    }

    // Keep pipe names to the full 32-character GUID: Unix CoreFxPipe_ paths
    // also include the temporary-directory prefix and have a short socket limit.
    // Actual OS-backed pipe read; cancellation of an observer is not a
    // terminal receipt from the physical operation. No guest pointer crosses await.
    private static void PhysicalPipeCompletionAfterObserverCancellation()
    {
        const int bytes = 1280;
        var budget = new ActorArenaBudget(bytes);
        long baseline = ActorArenaBudget.Process.ReservedBytes;
        for (int cycle = 0; cycle < 32; ++cycle)
        {
            ulong epoch = (ulong)cycle + 1;
            using var arena = new ActorArena(3014, epoch, 1024, 256, 4, 2, 2, budget);
            string pipeName = NewPhysicalPipeName();
            using var server = new NamedPipeServerStream(pipeName,
                PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            using var client = new NamedPipeClientStream(".", pipeName,
                PipeDirection.Out, PipeOptions.Asynchronous);
            var connecting = server.WaitForConnectionAsync();
            client.ConnectAsync().WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
            connecting.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
            var data = new byte[1];
            using var observerCancellation = new CancellationTokenSource();
            var other = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> physical, peer;
            using (var turn = arena.EnterTurn(3014, epoch))
            {
                physical = arena.TrackExternalCompletion<int>(turn, () =>
                {
                    Require(arena.OutstandingLifetimePins == 1, "read must be pinned before start");
                    return server.ReadAsync(data.AsMemory()).AsTask();
                });
                peer = arena.TrackExternalCompletion<int>(turn, () => other.Task);
                Require(arena.OutstandingLifetimePins == 2 && !physical.IsCompleted, "two live physical receipts");
            }
            var observer = physical.WaitAsync(observerCancellation.Token);
            observerCancellation.Cancel();
            try { observer.GetAwaiter().GetResult(); throw new Exception("observer unexpectedly succeeded"); }
            catch (OperationCanceledException e) when (e.CancellationToken == observerCancellation.Token) { }
            Require(!physical.IsCompleted && arena.OutstandingLifetimePins == 2,
                "cancelled observer is not terminal I/O");
            Require(!arena.Retire() && arena.IsRetired && !arena.IsReclaimed, "STOP waits for physical owners");
            other.SetResult(43);
            Require(peer.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 43, "peer result");
            Require(arena.OutstandingLifetimePins == 1 && budget.ReservedBytes == bytes &&
                ActorArenaBudget.Process.ReservedBytes == baseline + bytes && !arena.IsReclaimed,
                "stalled read retains all backing after peer settles");
            if ((cycle & 1) == 0)
            {
                client.WriteAsync(new byte[] { 42 }.AsMemory()).AsTask().WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                Require(physical.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 1 && data[0] == 42, "real read value");
            }
            else
            {
                client.Dispose();
                Require(physical.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 0, "real EOF");
            }
            Require(arena.IsReclaimed && arena.OutstandingLifetimePins == 0 && budget.ReservedBytes == 0 &&
                ActorArenaBudget.Process.ReservedBytes == baseline && arena.ReservedNativeBytes == 0,
                "actual I/O receipt releases final charge before observer");
            Require(arena.Retire() && budget.ReservedBytes == 0, "retire replay");
        }
        Console.WriteLine("ATTO_NET_PIPE_PHYSICAL_COMPLETION_PASS cycles=32 data=16 eof=16");
    }

    // Unlike observer cancellation, this token belongs to the actual read.
    // A second independent OS read retains its own credit regardless of order.
    private static void TwoPhysicalPipeReceiptsWithCancellation()
    {
        const int bytes = 1280;
        var budget = new ActorArenaBudget(bytes);
        long baseline = ActorArenaBudget.Process.ReservedBytes;
        for (int cycle = 0; cycle < 32; ++cycle)
        {
            ulong epoch = (ulong)cycle + 1;
            using var arena = new ActorArena(3015, epoch, 1024, 256, 4, 2, 2, budget);
            string nameA = NewPhysicalPipeName();
            string nameB = NewPhysicalPipeName();
            Require(nameA != nameB, "independent physical pipe identities");
            using var a = new NamedPipeServerStream(nameA, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            using var b = new NamedPipeServerStream(nameB, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            using var ac = new NamedPipeClientStream(".", nameA, PipeDirection.Out, PipeOptions.Asynchronous);
            using var bc = new NamedPipeClientStream(".", nameB, PipeDirection.Out, PipeOptions.Asynchronous);
            Task.WhenAll(a.WaitForConnectionAsync(), b.WaitForConnectionAsync(), ac.ConnectAsync(), bc.ConnectAsync())
                .WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
            using var ioCancellation = new CancellationTokenSource();
            var left = new byte[1];
            var right = new byte[1];
            Task<int> cancelled, data;
            using (var turn = arena.EnterTurn(3015, epoch))
            {
                cancelled = arena.TrackExternalCompletion<int>(turn, () => a.ReadAsync(left.AsMemory(), ioCancellation.Token).AsTask());
                data = arena.TrackExternalCompletion<int>(turn, () => b.ReadAsync(right.AsMemory()).AsTask());
                Require(!cancelled.IsCompleted && !data.IsCompleted && arena.OutstandingLifetimePins == 2, "two OS operations pending");
            }
            Require(!arena.Retire() && budget.ReservedBytes == bytes, "STOP retains both actual operations");
            void SettleCancellation()
            {
                ioCancellation.Cancel();
                try { cancelled.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult(); }
                catch (OperationCanceledException e) when (e.CancellationToken == ioCancellation.Token) { return; }
                throw new Exception("physical cancellation did not preserve token");
            }
            void SettleData()
            {
                bc.WriteAsync(new byte[] { 42 }.AsMemory()).AsTask().WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult();
                Require(data.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() == 1 && right[0] == 42, "peer OS read result");
            }
            if ((cycle & 1) == 0) SettleCancellation(); else SettleData();
            Require(!arena.IsReclaimed && arena.OutstandingLifetimePins == 1 && budget.ReservedBytes == bytes &&
                ActorArenaBudget.Process.ReservedBytes == baseline + bytes, "one physical owner still holds backing");
            if ((cycle & 1) == 0)
            {
                Require(!data.IsCompleted, "cancellation must not settle peer pipe");
                SettleData();
            }
            else
            {
                Require(!cancelled.IsCompleted, "data must not settle other pipe");
                SettleCancellation();
            }
            Require(arena.IsReclaimed && arena.OutstandingLifetimePins == 0 && arena.ReservedNativeBytes == 0 &&
                budget.ReservedBytes == 0 && ActorArenaBudget.Process.ReservedBytes == baseline, "two actual terminal receipts refund once");
            Require(arena.Retire() && budget.ReservedBytes == 0, "idempotent retirement");
        }
        Console.WriteLine("ATTO_NET_DUAL_PIPE_PHYSICAL_CANCEL_PASS cycles=32 cancel_first=16 data_first=16");
    }

    private static void ActorTerminationWaitsForSocketSettlement()
    {
        var timeout = TimeSpan.FromSeconds(5);
        using var listener = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        listener.Bind(new IPEndPoint(IPAddress.Loopback, 0));
        listener.Listen(1);
        using var sending = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        using var socketTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        sending.ConnectAsync(listener.LocalEndPoint!, socketTimeout.Token).AsTask().GetAwaiter().GetResult();
        using var receiving = listener.AcceptAsync(socketTimeout.Token).AsTask().GetAwaiter().GetResult();

        foreach (string terminal in new[] { "stop", "drain", "fault" })
        {
            using var runtime = new ActorRuntime(new ActorRuntimeOptions
            {
                ActorPersistentBytes = 1024,
                ActorScratchBytes = 256,
                MaxActors = 2,
                NativeBudgetBytes = 2560,
            });
            var readReady = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            var settle = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var started = new TaskCompletionSource<Task>(TaskCreationOptions.RunContinuationsAsynchronously);
            var reader = runtime.Spawn(ActorKind.Private, (context, _) =>
            {
                started.SetResult(context.TrackExternalCompletion(async () =>
                {
                    byte[] data = new byte[1];
                    int read = await receiving.ReceiveAsync(data.AsMemory(), SocketFlags.None, socketTimeout.Token)
                        .ConfigureAwait(false);
                    readReady.SetResult(read == 1 ? data[0] : -1);
                    await settle.Task.ConfigureAwait(false);
                }));
                if (terminal == "fault")
                    throw new ApplicationException("actor fault with pending socket settlement");
            });
            Task termination = runtime.ObserveTermination(reader);
            long readerBytes = runtime.NativeReservedBytes;
            try
            {
                runtime.Send(reader, []);
                Task physical = started.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(sending.SendAsync(new byte[] { 42 }.AsMemory(), SocketFlags.None, socketTimeout.Token)
                    .AsTask().GetAwaiter().GetResult() == 1, "write to the actor's loopback peer");
                Require(readReady.Task.WaitAsync(timeout).GetAwaiter().GetResult() == 42,
                    "observe real TCP completion before releasing its ownership");

                if (terminal == "stop")
                    runtime.Stop(reader);
                else if (terminal == "drain")
                    Require(ReferenceEquals(termination, runtime.DrainAndStop(reader)),
                        "graceful drain uses the same exact terminal receipt");
                Require(SpinWait.SpinUntil(() => runtime.LiveActors == 0, timeout),
                    "logical retirement precedes external settlement");
                Require(!termination.IsCompleted && !physical.IsCompleted &&
                        runtime.NativeReservedBytes == readerBytes,
                    "terminal receipt must wait while the old external owner holds its arena");
                ExpectInvalid(() => runtime.Send(reader, []), "retired reader cannot receive DATA");

                var peerResult = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
                var peer = runtime.Spawn(ActorKind.Shared, (context, _) =>
                {
                    var handle = context.AllocatePersistent(8);
                    context.Write(handle, 0, new byte[] { 43 });
                    Span<byte> value = stackalloc byte[1];
                    context.Read(handle, 0, value);
                    peerResult.SetResult(value[0]);
                });
                Task peerTermination = runtime.ObserveTermination(peer);
                runtime.Send(peer, []);
                Require(peerResult.Task.WaitAsync(timeout).GetAwaiter().GetResult() == 43,
                    "peer progresses on its own arena before old retirement");
                runtime.Stop(peer);
                peerTermination.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(!termination.IsCompleted && runtime.NativeReservedBytes == readerBytes,
                    "peer retirement cannot settle the old actor");

                settle.SetResult();
                physical.WaitAsync(timeout).GetAwaiter().GetResult();
                if (terminal == "fault")
                    ExpectInvalid(() => termination.WaitAsync(timeout).GetAwaiter().GetResult(),
                        "faulted termination preserves the terminal fault after settlement");
                else
                    termination.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(runtime.NativeReservedBytes == 0, "terminal receipt follows the exact native refund");
            }
            finally
            {
                settle.TrySetResult();
            }
        }
        Console.WriteLine("ATTO_NET_ACTOR_TCP_TERMINATION_SETTLEMENT_PASS stop=1 drain=1 fault=1");
    }

    private static void ExpectInvalid(Action action, string scenario)
    {
        try { action(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("External completion unexpectedly admitted: " + scenario);
    }
    // Unix named pipes add CoreFxPipe_ beneath TMPDIR. Keep the full GUID
    // identity in a path-safe, 22-character base64url encoding, avoiding the
    // macOS 104-byte socket-path limit on normal hosted runner TMPDIR paths.
    private static string NewPhysicalPipeName()
    {
        string name = Convert.ToBase64String(Guid.NewGuid().ToByteArray())
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        Require(name.Length == 22, "compact physical pipe identity");
        return name;
    }

    private static void Require(bool condition, string scenario)
    {
        if (!condition) throw new Exception("External completion regression: " + scenario);
    }
}

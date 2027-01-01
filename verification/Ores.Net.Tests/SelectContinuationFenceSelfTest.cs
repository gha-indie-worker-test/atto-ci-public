using Ores.Net.Runtime;

// No actor scheduler integration is assumed: this verifies the fence's
// bounded, generation-owned ticket admission and terminal shutdown contract.
internal static class SelectContinuationFenceSelfTest
{
    private static void Require(bool ok, string why)
    {
        if (!ok) throw new Exception("select continuation fence: " + why);
    }

    private static void Reject<T>(Action action, string why) where T : Exception
    {
        try { action(); }
        catch (T) { return; }
        throw new Exception("select continuation fence admitted " + why);
    }

    // Same eight-operation, five-step subset replayed against JS and Forge.
    // Independent reference tracks logical tickets and physical leases separately.
    private static void ResearchTraceDifferential()
    {
        for (int trace = 0; trace < 32768; trace++)
        {
            var fence = new SelectContinuationFence(maxTickets: 2);
            var tickets = new List<(SelectContinuationFence.Ticket Ticket, bool Live)>();
            var leases = new List<(SelectContinuationFence.Execution Lease, bool Live)>();
            ulong generation = 1;
            bool closed = false;
            int Pending() => tickets.Count(t => t.Live);
            int Running() => leases.Count(l => l.Live);
            int code = trace;
            try
            {
                for (int step = 0; step < 5; step++)
                {
                    int op = code % 8;
                    code /= 8;
                    switch (op)
                    {
                        case 0: case 7:
                        {
                            bool want = op == 0 && !closed && Pending() + Running() < 2;
                            SelectContinuationFence.Ticket? ticket = null;
                            try { ticket = fence.Register(op == 0 ? generation : generation - 1); }
                            catch (InvalidOperationException) { }
                            Require((ticket is not null) == want, "trace register");
                            if (ticket is not null) tickets.Add((ticket, true));
                            break;
                        }
                        case 1:
                        {
                            int last = tickets.Count - 1;
                            bool want = last >= 0 && tickets[last].Live && !closed;
                            var lease = fence.TryClaim(last < 0 ? null : tickets[last].Ticket);
                            Require((lease is not null) == want, "trace claim");
                            if (lease is not null)
                            {
                                tickets[last] = (tickets[last].Ticket, false);
                                leases.Add((lease, true));
                            }
                            break;
                        }
                        case 2:
                            if (tickets.Count > 0)
                            {
                                var t = tickets[0];
                                Require(t.Ticket.Close() == t.Live, "trace cancel");
                                tickets[0] = (t.Ticket, false);
                            }
                            break;
                        case 3: case 4:
                            if (leases.Count > 0)
                            {
                                int i = op == 3 ? 0 : leases.Count - 1;
                                var l = leases[i];
                                Require(l.Lease.Close() == l.Live, "trace release");
                                leases[i] = (l.Lease, false);
                            }
                            break;
                        case 5:
                        {
                            bool want = !closed && Running() == 0;
                            Require(fence.Advance(generation) == want, "trace advance");
                            if (want)
                            {
                                generation++;
                                for (int i = 0; i < tickets.Count; i++)
                                    tickets[i] = (tickets[i].Ticket, false);
                            }
                            break;
                        }
                        case 6:
                            Require(fence.Close() == !closed, "trace close");
                            closed = true;
                            for (int i = 0; i < tickets.Count; i++)
                                tickets[i] = (tickets[i].Ticket, false);
                            break;
                    }
                    Require(fence.Generation == generation && fence.Closed == closed,
                        "trace generation and close");
                    Require(fence.PendingTickets == Pending() && fence.Executing == Running()
                        && Pending() + Running() <= 2, "trace credit accounting");
                    Require(fence.RetirementReady == (closed && Pending() == 0 && Running() == 0),
                        "trace retirement");
                    foreach (var t in tickets) Require(t.Ticket.Active == t.Live, "trace ticket liveness");
                    foreach (var l in leases) Require(l.Lease.Active == l.Live, "trace lease liveness");
                }
            }
            finally
            {
                fence.Close();
                foreach (var l in leases) l.Lease.Dispose();
            }
            Require(fence.RetirementReady, "trace final cleanup");
        }
    }

    public static void Run(bool print = true)
    {
        ResearchTraceDifferential();
        Reject<ArgumentOutOfRangeException>(
            () => _ = new SelectContinuationFence(generation: 0),
            "zero generation");
        Reject<ArgumentOutOfRangeException>(
            () => _ = new SelectContinuationFence(maxTickets: 0),
            "zero ticket capacity");
        Reject<ArgumentOutOfRangeException>(
            () => _ = new SelectContinuationFence(maxTickets: 4097),
            "oversized ticket capacity");

        var fence = new SelectContinuationFence(generation: 3, maxTickets: 2);
        Require(fence.Generation == 3 && !fence.Closed && fence.PendingTickets == 0,
            "new fence identity and state");
        var first = fence.Register(3);
        var second = fence.Register(3);
        Require(first.Active && second.Active && fence.PendingTickets == 2,
            "ticket identity and bounded admission");
        Reject<InvalidOperationException>(() => _ = fence.Register(3),
            "over-capacity ticket");
        Reject<InvalidOperationException>(() => _ = fence.Register(2),
            "stale registration");
        Require(fence.PendingTickets == 2, "failed registrations did not mutate slots");

        Require(fence.TryConsume(first), "first consumption");
        Require(!fence.TryConsume(first) && !first.Active,
            "ticket may not be consumed twice");
        var reused = fence.Register(3);
        Require(!fence.TryConsume(first) && reused.Active,
            "reused slot cannot resurrect an old ticket");
        Require(second.Close() && !second.Active && !second.Close(),
            "close releases one ticket exactly once");
        Require(fence.PendingTickets == 1, "close releases only its own ticket");

        Require(!fence.Advance(2) && fence.Generation == 3,
            "stale generation cannot advance");
        Require(fence.Advance(3) && fence.Generation == 4,
            "generation advances exactly once");
        Require(!reused.Active && !fence.TryConsume(reused) &&
                fence.PendingTickets == 0,
            "generation advance invalidates outstanding tickets");
        Reject<InvalidOperationException>(() => _ = fence.Register(3),
            "stale generation after advance");

        var current = fence.Register(4);
        Require(current.Active && fence.PendingTickets == 1,
            "new generation admits new ticket");
        Require(fence.Close() && fence.Closed && fence.PendingTickets == 0,
            "terminal close retires pending tickets");
        Require(!fence.Close() && !current.Close() &&
                !fence.TryConsume(current) && !fence.Advance(4),
            "terminal close is idempotent, non-reopening");
        Reject<InvalidOperationException>(() => _ = fence.Register(4),
            "registration after terminal close");

        var terminal = new SelectContinuationFence(ulong.MaxValue, 1);
        Reject<OverflowException>(
            () => _ = terminal.Advance(ulong.MaxValue),
            "generation overflow");
        Require(!terminal.Closed && terminal.Generation == ulong.MaxValue,
            "generation overflow must not close or mutate generation");
        // C# nullability is part of the public admission contract:
        // a missing completion must never change a live ticket.
        var nullGuard = new SelectContinuationFence(maxTickets: 1);
        var nullGuardTicket = nullGuard.Register(1);
        Require(!nullGuard.TryConsume(null) && nullGuardTicket.Active &&
                nullGuard.PendingTickets == 1,
            "null completion cannot consume a real ticket");
        Require(nullGuardTicket.Close(), "null-guard cleanup");

        // Same-ticket consumption and cancellation have one linearization
        // point under the fence lock. Exactly one contender may win.
        var race = new SelectContinuationFence(generation: 8, maxTickets: 1);
        var racedTicket = race.Register(8);
        int consumed = 0;
        int cancelled = 0;
        Parallel.Invoke(
            () => { if (race.TryConsume(racedTicket))
                Interlocked.Increment(ref consumed); },
            () => { if (racedTicket.Close())
                Interlocked.Increment(ref cancelled); });
        Require(consumed + cancelled == 1 &&
                !racedTicket.Active && race.PendingTickets == 0,
            "consume/close race must have exactly one winner");

        // Concurrent duplicate delivery cannot replay a single ticket,
        // even when many producer threads observe the same receipt.
        var replayFence = new SelectContinuationFence(generation: 9, maxTickets: 1);
        var replay = replayFence.Register(9);
        int replayWinners = 0;
        Parallel.For(0, 128, _ =>
        {
            if (replayFence.TryConsume(replay))
                Interlocked.Increment(ref replayWinners);
        });
        Require(replayWinners == 1 && replayFence.PendingTickets == 0,
            "128 competing deliveries consumed one ticket exactly once");

        // Capacity checks are atomic even under concurrently registering
        // producers. Losing registrations must neither allocate extra slots
        // nor invalidate the eight winners.
        var parallelFence = new SelectContinuationFence(generation: 10, maxTickets: 8);
        var accepted = new System.Collections.Concurrent.ConcurrentBag<
            SelectContinuationFence.Ticket>();
        int rejected = 0;
        Parallel.For(0, 128, _ =>
        {
            try { accepted.Add(parallelFence.Register(10)); }
            catch (InvalidOperationException)
            {
                Interlocked.Increment(ref rejected);
            }
        });
        Require(accepted.Count == 8 && rejected == 120 &&
                parallelFence.PendingTickets == 8 &&
                accepted.All(ticket => ticket.Active),
            "concurrent admission must preserve exact capacity");
        Parallel.ForEach(accepted, ticket =>
        {
            if (!ticket.Close())
                throw new Exception("concurrent ticket retirement failed");
        });
        Require(parallelFence.PendingTickets == 0,
            "concurrent cancellation retires every admitted ticket");

        // Terminal close and delivery may race: either a delivery consumes
        // before close or it loses after close, but nothing remains live.
        var closingFence = new SelectContinuationFence(generation: 11, maxTickets: 1);
        var closingTicket = closingFence.Register(11);
        int deliveredBeforeClose = 0;
        int terminalCloses = 0;
        Parallel.Invoke(
            () => { if (closingFence.TryConsume(closingTicket))
                Interlocked.Increment(ref deliveredBeforeClose); },
            () => { if (closingFence.Close())
                Interlocked.Increment(ref terminalCloses); });
        Require(terminalCloses == 1 && deliveredBeforeClose <= 1 &&
                closingFence.Closed && closingFence.PendingTickets == 0 &&
                !closingTicket.Active && !closingFence.TryConsume(closingTicket),
            "terminal close/delivery race leaves no reusable completion");
        Reject<InvalidOperationException>(() => _ = closingFence.Register(11),
            "terminal close reopened by late producer");

        // A receipt from another fence has the same initial slot/id and
        // generation, but may never consume this fence's live ticket.
        var ownerA = new SelectContinuationFence(generation: 19, maxTickets: 1);
        var ownerB = new SelectContinuationFence(generation: 19, maxTickets: 1);
        var ticketA = ownerA.Register(19);
        var ticketB = ownerB.Register(19);
        Require(!ownerA.TryConsume(ticketB) && !ownerB.TryConsume(ticketA) &&
                ticketA.Active && ticketB.Active &&
                ownerA.PendingTickets == 1 && ownerB.PendingTickets == 1,
            "foreign fence tickets cannot retire local slots");
        Require(ticketA.Close() && ticketB.Close(),
            "foreign-ticket isolation preserves independent cleanup");

        // A stale ticket must not close a newly admitted ticket reusing
        // its slot after generation advancement.
        var reuseFence = new SelectContinuationFence(generation: 20, maxTickets: 1);
        var staleTicket = reuseFence.Register(20);
        Require(reuseFence.Advance(20), "slot-reuse generation advances");
        var freshTicket = reuseFence.Register(21);
        Require(!staleTicket.Close() && !reuseFence.TryConsume(staleTicket) &&
                freshTicket.Active && reuseFence.PendingTickets == 1,
            "stale close cannot retire a successor generation ticket");
        Require(reuseFence.TryConsume(freshTicket) && reuseFence.PendingTickets == 0,
            "successor ticket survives stale receipt");

        // Exercise the four competing linearization points repeatedly.
        // Consumption and ticket close are mutually exclusive; advance may
        // win either side, but terminal close always leaves no live receipts.
        for (var round = 0; round < 256; round++)
        {
            var stressedFence = new SelectContinuationFence(
                generation: 22, maxTickets: 1);
            var stressedTicket = stressedFence.Register(22);
            int ticketWinners = 0;
            int fenceClosers = 0;
            Parallel.Invoke(
                () => { if (stressedFence.TryConsume(stressedTicket))
                    Interlocked.Increment(ref ticketWinners); },
                () => { if (stressedTicket.Close())
                    Interlocked.Increment(ref ticketWinners); },
                () => { _ = stressedFence.Advance(22); },
                () => { if (stressedFence.Close())
                    Interlocked.Increment(ref fenceClosers); });
            Require(ticketWinners <= 1 && fenceClosers == 1 &&
                    stressedFence.Closed && stressedFence.PendingTickets == 0 &&
                    !stressedTicket.Active &&
                    !stressedFence.TryConsume(stressedTicket) &&
                    !stressedFence.Advance(stressedFence.Generation),
                "256-round terminal lifecycle race preserves ticket isolation");
        }

        // A logical claim is not physical retirement. Stop and rollover
        // must respect the live execution lease, even after the slot clears.
        var leased = new SelectContinuationFence(maxTickets: 2);
        var claimedTicket = leased.Register(1);
        var pendingTicket = leased.Register(1);
        var execution = leased.TryClaim(claimedTicket)
            ?? throw new Exception("execution claim unexpectedly failed");
        Require(leased.Executing == 1 && leased.PendingTickets == 1,
            "claim preserves physical credit");
        Require(!leased.Advance(1) && leased.TryClaim(claimedTicket) is null,
            "cannot advance or replay while executing");
        Reject<InvalidOperationException>(() => _ = leased.Register(1),
            "physical capacity retained during execution");
        Require(leased.Close() && !pendingTicket.Active && !leased.RetirementReady,
            "terminal close revokes pending but waits for physical execution");
        int releases = 0;
        Parallel.For(0, 128, _ =>
        {
            if (execution.Close()) Interlocked.Increment(ref releases);
        });
        Require(releases == 1 && leased.Executing == 0 && leased.RetirementReady,
            "lease retires exactly once under concurrent close");
        var reusable = new SelectContinuationFence(maxTickets: 1);
        var previous = reusable.Register(1);
        using (var lease = reusable.TryClaim(previous)
            ?? throw new Exception("claim failed"))
        {
            Require(!reusable.Advance(1), "advance fenced by live lease");
        }
        Require(reusable.Advance(1), "advance succeeds after disposal");
        var successor = reusable.Register(2);
        Require(reusable.TryClaim(previous) is null && successor.Active,
            "old ticket cannot claim successor generation");
        Require(successor.Close(), "successor cleanup");

        // Same bounded mixed-lease churn as the JavaScript profile.
        var mixed = new SelectContinuationFence(maxTickets: 64);
        var prior = Array.Empty<SelectContinuationFence.Ticket>();
        for (var round = 0; round < 256; round++)
        {
            var tickets = Enumerable.Range(0, 64)
                .Select(_ => mixed.Register(mixed.Generation)).ToArray();
            var leases = tickets.Take(32)
                .Select(t => mixed.TryClaim(t) ?? throw new Exception("claim failed")).ToArray();
            Require(mixed.Executing == 32 && mixed.PendingTickets == 32,
                "mixed physical and pending credit");
            Reject<InvalidOperationException>(() => _ = mixed.Register(mixed.Generation),
                "mixed over-capacity");
            Require(!mixed.Advance(mixed.Generation), "live execution fences rollover");
            foreach (var stale in prior)
                Require(mixed.TryClaim(stale) is null && !stale.Close(), "stale ticket cannot retire new slot");
            foreach (var pending in tickets.Skip(32))
                Require(pending.Close(), "pending slot retirement");
            var fresh = Enumerable.Range(0, 32)
                .Select(_ => mixed.Register(mixed.Generation)).ToArray();
            Parallel.ForEach(leases, lease =>
            {
                Require(lease.Close() && !lease.Close(), "exactly-once lease release");
            });
            Require(mixed.Executing == 0 && mixed.PendingTickets == 32,
                "mixed credit after physical release");
            Require(mixed.Advance(mixed.Generation) && mixed.PendingTickets == 0,
                "rollover clears only pending slots");
            prior = tickets.Concat(fresh).ToArray();
        }
        Require(mixed.Close() && mixed.RetirementReady, "final mixed retirement");

        var dispatch = new SelectContinuationFence(maxTickets: 1);
        var dispatchTicket = dispatch.Register(1);
        var completion = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var invocation = dispatch.TryInvokeAsync(dispatchTicket,
            async () => { await completion.Task.ConfigureAwait(false); });
        Require(dispatch.Executing == 1 && !invocation.IsCompleted &&
                !dispatch.Advance(1), "async callback retains execution credit");
        Require(!dispatch.TryInvokeAsync(dispatchTicket,
            () => throw new Exception("duplicate callback")).AsTask().GetAwaiter().GetResult(),
            "duplicate dispatch cannot execute callback");
        Require(dispatch.Close() && !dispatch.RetirementReady,
            "terminal close waits for async callback");
        completion.SetResult(true);
        Require(invocation.AsTask().GetAwaiter().GetResult() && dispatch.RetirementReady,
            "async callback release makes shutdown ready");
        var failingDispatch = new SelectContinuationFence(maxTickets: 1);
        var failingTicket = failingDispatch.Register(1);
        Reject<ArgumentNullException>(() => failingDispatch.TryInvokeAsync(
            failingTicket, null!).AsTask().GetAwaiter().GetResult(), "null dispatch callback");
        Require(failingTicket.Active, "invalid callback does not consume ticket");
        Reject<InvalidOperationException>(() => failingDispatch.TryInvokeAsync(
            failingTicket, () => throw new InvalidOperationException("callback"))
            .AsTask().GetAwaiter().GetResult(), "failing dispatch callback");
        Require(failingDispatch.Executing == 0 && failingDispatch.Advance(1),
            "failing callback retires execution credit");

        // 64 independent asynchronous failures: physical completion and
        // generation/owner identity must remain independent of other fences.
        var owners = new SelectContinuationFence[64];
        var failureTickets = new SelectContinuationFence.Ticket[64];
        var failurePending = new SelectContinuationFence.Ticket[64];
        var gates = new TaskCompletionSource<bool>[64];
        var invocations = new Task<bool>[64];
        for (int i = 0; i < owners.Length; i++)
        {
            var owner = owners[i] = new SelectContinuationFence(maxTickets: 2);
            failureTickets[i] = owner.Register(1);
            failurePending[i] = owner.Register(1);
            var gate = gates[i] = new TaskCompletionSource<bool>(
                TaskCreationOptions.RunContinuationsAsynchronously);
            invocations[i] = owner.TryInvokeAsync(failureTickets[i],
                async () => { await gate.Task.ConfigureAwait(false); }).AsTask();
        }
        for (int i = 0; i < owners.Length; i++)
        {
            var owner = owners[i];
            Require(owner.TryClaim(failurePending[(i + 1) % owners.Length]) is null,
                "foreign failurePending identity rejected");
            Require(!owner.Advance(1) && owner.Close() &&
                !failurePending[i].Active && !owner.RetirementReady,
                "terminal close retains physical credit");
        }
        for (int i = owners.Length - 1; i >= 0; i--)
        {
            int index = i;
            gates[index].SetException(new InvalidOperationException("actor failure"));
            Reject<InvalidOperationException>(() => invocations[index].GetAwaiter().GetResult(),
                "callback failure must propagate");
            Require(owners[index].Executing == 0 && owners[index].PendingTickets == 0 &&
                owners[index].RetirementReady, "failed invocation retires only its owner");
            if (index > 0)
                Require(!owners[index - 1].RetirementReady, "unsettled peer retains credit");
            var next = new SelectContinuationFence(maxTickets: 2);
            var successorTicket = next.Register(1);
            Require(next.TryClaim(failureTickets[index]) is null &&
                next.TryClaim(failurePending[index]) is null && successorTicket.Active,
                "successor refuses old owner failureTickets");
            Require(successorTicket.Close() && next.Close() && next.RetirementReady,
                "successor cleanup");
        }

        // Match the native and JS fixed-capacity generation stress target.
        var stress = new SelectContinuationFence(maxTickets: 4);
        SelectContinuationFence.Ticket? oldTicket = null;
        for (int i = 0; i < 1_000_000; i++)
        {
            var generation = stress.Generation;
            var stressTicket = stress.Register(generation);
            using var stressLease = stress.TryClaim(stressTicket) ??
                throw new Exception("stress claim failed");
            Require(stress.Executing == 1 && !stress.Advance(generation),
                "live execution fences generation");
            Require(stress.TryClaim(stressTicket) is null && !stressTicket.Close(),
                "duplicate completion rejected");
            if (oldTicket is not null)
                Require(stress.TryClaim(oldTicket) is null && !oldTicket.Close(),
                    "stale completion rejected");
            Require(stressLease.Close() && !stressLease.Close() && stress.Advance(generation) &&
                stress.PendingTickets == 0 && stress.Executing == 0,
                "exactly-once release and reusable capacity");
            oldTicket = stressTicket;
        }
        Require(stress.Close() && stress.RetirementReady, "stress retirement");

        // One physically retained callback shares a two-credit domain with
        // a peer that repeatedly claims and releases the remaining credit.
        var mixedDispatch = new SelectContinuationFence(maxTickets: 2);
        var stalledTicket = mixedDispatch.Register(1);
        var releaseStalled = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var stalledInvocation = mixedDispatch.TryInvokeAsync(stalledTicket,
            async () => { await releaseStalled.Task.ConfigureAwait(false); }).AsTask();
        try
        {
            Require(mixedDispatch.Executing == 1 && !stalledInvocation.IsCompleted,
                "stalled callback retains one execution credit");
            for (int i = 0; i < 64; i++)
            {
                var peerTicket = mixedDispatch.Register(1);
                Reject<InvalidOperationException>(() => _ = mixedDispatch.Register(1),
                    "mixed execution and pending capacity");
                Require(mixedDispatch.TryInvokeAsync(peerTicket, () => ValueTask.CompletedTask)
                    .AsTask().WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult(),
                    "peer callback makes progress within test deadline");
                Require(mixedDispatch.Executing == 1 && mixedDispatch.PendingTickets == 0,
                    "peer retirement preserves stalled credit");
                Require(!mixedDispatch.Advance(1), "live callback fences generation rollover");
            }
            Require(mixedDispatch.Close() && !mixedDispatch.RetirementReady,
                "close must retain live callback");
        }
        finally
        {
            // Ensure closure even if a peer assertion fails; never hang the test
            // indefinitely while waiting for physical retirement.
            mixedDispatch.Close();
            releaseStalled.TrySetCanceled();
            try { stalledInvocation.WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(stalledInvocation.IsCanceled && mixedDispatch.RetirementReady &&
                mixedDispatch.Executing == 0 && mixedDispatch.PendingTickets == 0,
            "cancelled physical callback releases only after exit");

        if (print) Console.WriteLine("Select continuation fence lifecycle checks passed");
    }
}

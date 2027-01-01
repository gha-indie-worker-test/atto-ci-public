using Ores.Net.Runtime;

internal static class SelectableI64FutureSelfTest
{
    private static void Require(bool value, string reason)
    {
        if (!value) throw new Exception("Selectable Future regression: " + reason);
    }

    private static SelectableI64Future.Subscription Bind(
        SelectableI64Future future,
        SelectArbiter.Registration registration,
        Action<SelectableI64Future.Result> result,
        Action? callback = null)
    {
        return future.SubscribeReady(subscription =>
        {
            callback?.Invoke();
            SelectableI64Future.Result outcome = default;
            var won = registration.TryWin(() =>
                future.TryCommit(subscription, out outcome));
            if (won) result(outcome);
        });
    }

    private static void PendingResolveWinsWithValue()
    {
        var future = new SelectableI64Future();
        using var select = new SelectArbiter(1);
        var arm = select.RegisterCase(0);
        SelectableI64Future.Result result = default;
        var callbacks = 0;
        var wait = Bind(future, arm, r => result = r, () => callbacks++);
        arm.Arm(() => wait.Close());

        Require(select.Winner is null, "pending Future keeps select pending");
        Require(future.Resolve(42), "first resolution succeeds");
        Require(select.Winner == 0, "resolved Future wins");
        Require(callbacks == 1, "one readiness callback");
        Require(result.Status == SelectableI64Future.FutureStatus.Value &&
                result.Value == 42,
            "winning result carries value");
        Require(future.PendingWaiters == 0, "winning subscription closes");
    }

    private static void CompletionIsImmutableAndNonConsuming()
    {
        var future = new SelectableI64Future();
        Require(future.Resolve(7), "initial completion");
        Require(!future.Resolve(8), "second resolution rejected");
        Require(!future.Cancel(), "terminal Future cannot cancel");

        for (var i = 0; i < 2; i++)
        {
            using var select = new SelectArbiter(1);
            var arm = select.RegisterCase(0);
            SelectableI64Future.Result result = default;
            var wait = Bind(future, arm, r => result = r);
            arm.Arm(() => wait.Close());
            Require(select.Winner == 0, "terminal Future immediately ready");
            Require(result.Status == SelectableI64Future.FutureStatus.Value &&
                    result.Value == 7,
                "independent observer sees same immutable value");
        }
    }

    private static void StaleSameFutureNotificationCannotWinLoser()
    {
        var future = new SelectableI64Future();
        using var select = new SelectArbiter(2);
        var first = select.RegisterCase(0);
        var second = select.RegisterCase(1);
        var firstCallbacks = 0;
        var secondCallbacks = 0;
        var sideEffects = 0;

        var firstWait = Bind(future, first,
            _ => sideEffects++, () => firstCallbacks++);
        var secondWait = Bind(future, second,
            _ => sideEffects += 100, () => secondCallbacks++);
        first.Arm(() => firstWait.Close());
        second.Arm(() => secondWait.Close());

        Require(future.Resolve(9), "completion");
        Require(select.Winner == 0, "first registration wins");
        Require(firstCallbacks == 1 && secondCallbacks == 1,
            "captured stale loser callback may execute");
        Require(sideEffects == 1,
            "stale losing callback cannot run arm side effect");
        Require(future.PendingWaiters == 0, "winner and loser detached");
    }

    private static void SelectCancellationRevokesSubscription()
    {
        var future = new SelectableI64Future();
        using var select = new SelectArbiter(1);
        var arm = select.RegisterCase(0);
        var callbacks = 0;
        var wait = Bind(future, arm, _ => { }, () => callbacks++);
        arm.Arm(() => wait.Close());

        Require(future.PendingWaiters == 1, "waiter registered");
        Require(select.Cancel(), "select cancellation");
        Require(future.PendingWaiters == 0, "waiter revoked");
        Require(future.Resolve(5), "Future may complete after select cancel");
        Require(callbacks == 0, "revoked callback never fires");
    }

    private static void CancellationAndFailureAreTerminalOutcomes()
    {
        var cancelled = new SelectableI64Future();
        using (var select = new SelectArbiter(1))
        {
            var arm = select.RegisterCase(0);
            SelectableI64Future.Result result = default;
            var wait = Bind(cancelled, arm, r => result = r);
            arm.Arm(() => wait.Close());
            Require(cancelled.Cancel(), "Future cancellation");
            Require(select.Winner == 0 &&
                    result.Status == SelectableI64Future.FutureStatus.Cancelled,
                "cancelled Future is selectable");
        }

        var failed = new SelectableI64Future();
        using (var select = new SelectArbiter(1))
        {
            var arm = select.RegisterCase(0);
            SelectableI64Future.Result result = default;
            var wait = Bind(failed, arm, r => result = r);
            arm.Arm(() => wait.Close());
            var failure = new InvalidOperationException("boom");
            Require(failed.Fail(failure), "Future failure");
            Require(select.Winner == 0 &&
                    result.Status == SelectableI64Future.FutureStatus.Failed &&
                    ReferenceEquals(result.Error, failure),
                "failed Future preserves failure");
        }
    }

    private static void NotificationFailureIsRecorded()
    {
        var future = new SelectableI64Future(2);
        var wait = future.SubscribeReady(_ =>
            throw new InvalidOperationException("notify failed"));
        Require(future.Resolve(1), "completion survives callback failure");
        Require(future.NotificationFailure is InvalidOperationException,
            "notification failure retained");
        Require(wait.Close(), "failed callback waiter remains revocable");
        Require(future.PendingWaiters == 0, "failed waiter detached");
    }

    private static void ForeignSubscriptionFailsClosed()
    {
        var first = new SelectableI64Future();
        var second = new SelectableI64Future();
        var foreign = first.SubscribeReady(_ => { });
        Require(!second.TryCommit(foreign, out _),
            "foreign subscription cannot commit");
        Require(foreign.Close(), "source subscription remains revocable");
    }


    // Same ten histories as native LLVM/Forge: terminal Future outcomes,
    // channel winner and cancellation, before and after waiter attachment.
    private static void MixedFutureAndChannel()
    {
        for (var mode = 0; mode < 5; mode++)
        foreach (var early in new[] { false, true })
        {
            var f = new SelectableI64Future(4);
            var c = new SelectableI64Channel(1, 4);
            using var select = new SelectArbiter(2);
            var fr = select.RegisterCase(0);
            var cr = select.RegisterCase(1);
            SelectableI64Future.Result fv = default;
            SelectableI64Channel.ReadResult cv = default;
            int fw = 0, cw = 0;
            void Complete()
            {
                Require(mode switch
                {
                    1 => f.Cancel(),
                    2 => f.Fail(new InvalidOperationException("fault")),
                    _ => f.Resolve(42)
                }, "terminal Future");
            }
            if (early && mode < 3) Complete();
            if (early && mode == 3) Require(c.TryWrite(17), "early channel write");
            if (early && mode == 4) Require(select.Cancel(), "early cancellation");
            var fs = Bind(f, fr, r => { fv = r; fw++; });
            fr.Arm(() => fs.Close());
            var cs = c.SubscribeReadable(s =>
            {
                SelectableI64Channel.ReadResult r = default;
                var batch = c.CreateNotificationBatch();
                if (cr.TryWin(() => c.TryCommitRead(s, out r, batch)))
                {
                    cv = r;
                    cw++;
                }
                batch.Dispatch();
            });
            cr.Arm(() => cs.Close());
            if (mode < 3)
            {
                if (!early) Complete();
                Require(c.TryWrite(17), "losing channel write");
                Require(select.Winner == 0 && fw == 1 && cw == 0, "Future winner once");
                Require(fv.Status == (mode switch
                {
                    1 => SelectableI64Future.FutureStatus.Cancelled,
                    2 => SelectableI64Future.FutureStatus.Failed,
                    _ => SelectableI64Future.FutureStatus.Value
                }), "Future terminal result");
                Require(c.TryRead(out var untouched) && untouched == 17, "loser conserved");
            }
            else if (mode == 3)
            {
                if (!early) Require(c.TryWrite(17), "channel completion");
                Require(f.Resolve(42), "loser Future remains live");
                Require(select.Winner == 1 && fw == 0 && cw == 1 && cv.Value == 17, "channel winner once");
                Require(!c.TryRead(out _), "channel consumed once");
            }
            else
            {
                if (!early) Require(select.Cancel(), "late cancellation");
                Require(f.Resolve(42) && c.TryWrite(17), "sources remain live");
                Require(select.Winner is null && fw == 0 && cw == 0 &&
                    c.TryRead(out var untouched) && untouched == 17, "cancel consumes neither source");
            }
            Require(f.PendingWaiters == 0 && c.PendingReaders == 0, "both registrations retired");
            SelectableI64Future.Result again = default;
            var receipt = f.SubscribeReady(s => Require(f.TryCommit(s, out again), "independent observer"));
            Require(!receipt.Active && again.Status == f.Status, "Future outcome immutable");
        }
    }


    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    private static (SelectableI64Future.Subscription, WeakReference) Capture(SelectableI64Future f)
    {
        var target = new object();
        var weak = new WeakReference(target);
        var ticket = f.SubscribeReady(_ => GC.KeepAlive(target));
        return (ticket, weak);
    }

    private static void TerminalReceiptDoesNotRetainCallbackCapture()
    {
        foreach (bool late in new[] { false, true })
        {
            var f = new SelectableI64Future(1);
            if (late) Require(f.Resolve(42), "early completion");
            var (ticket, weak) = Capture(f);
            if (!late) Require(f.Resolve(42), "late completion");
            // The ticket is intentionally still live, but the one-shot
            // closure is no longer needed. No reflection or timing sleep.
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            Require(!weak.IsAlive, "terminal receipt retained callback capture");
            Require(ticket.Active && f.PendingWaiters == 1, "receipt stays live");
            Require(f.TryCommit(ticket, out var result) && result.Value == 42, "receipt still commits");
            Require(!ticket.Active && f.PendingWaiters == 0, "receipt retired");
            GC.KeepAlive(f);
        }
    }

    public static void Run()
    {
        PendingResolveWinsWithValue();
        CompletionIsImmutableAndNonConsuming();
        StaleSameFutureNotificationCannotWinLoser();
        SelectCancellationRevokesSubscription();
        CancellationAndFailureAreTerminalOutcomes();
        NotificationFailureIsRecorded();
        ForeignSubscriptionFailsClosed();
        MixedFutureAndChannel();
        TerminalReceiptDoesNotRetainCallbackCapture();
    }
}

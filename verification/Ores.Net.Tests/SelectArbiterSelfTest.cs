using Ores.Net.Runtime;

internal static class SelectArbiterSelfTest
{
    private static void Require(bool value, string reason)
    {
        if (!value) throw new Exception("Select arbiter regression: " + reason);
    }

    private static void FirstWinnerRevokesLosersExactlyOnce()
    {
        const int count = 16;
        using var select = new SelectArbiter(count);
        var registrations = new SelectArbiter.Registration[count];
        var revoked = new int[count];

        for (var i = 0; i < count; i++)
        {
            var index = i;
            registrations[i] = select.RegisterCase(i);
            registrations[i].Arm(() => Interlocked.Increment(ref revoked[index]));
        }

        var wins = 0;
        Parallel.For(0, count, i =>
        {
            if (registrations[i].TryWin())
                Interlocked.Increment(ref wins);
        });

        Require(wins == 1, "concurrent ready race must have exactly one winner");
        var winner = select.Winner;
        Require(winner.HasValue, "winner index missing");
        var winnerIndex = winner.GetValueOrDefault();

        var revokedTotal = 0;
        for (var i = 0; i < count; i++)
        {
            var observed = Volatile.Read(ref revoked[i]);
            Require(observed == (i == winnerIndex ? 0 : 1),
                "loser revocation count mismatch at index " + i);
            revokedTotal += observed;
        }
        Require(revokedTotal == count - 1, "all and only losers are revoked");
        Require(registrations[winnerIndex].IsWinner, "winning registration identity");
    }

    private static void TerminalBeforeArmRevokesLateLoser()
    {
        using var select = new SelectArbiter(2);
        var winner = select.RegisterCase(0);
        var loser = select.RegisterCase(1);
        var winnerRevoked = 0;
        var loserRevoked = 0;

        Require(winner.TryWin(), "first case should win");
        winner.Arm(() => winnerRevoked++);
        loser.Arm(() => loserRevoked++);

        Require(winnerRevoked == 0, "winner must never be revoked as loser");
        Require(loserRevoked == 1, "late loser revoker must run immediately");
    }

    private static void CancellationRevokesArmedAndLateCases()
    {
        using var select = new SelectArbiter(2);
        var first = select.RegisterCase(0);
        var second = select.RegisterCase(1);
        var firstRevoked = 0;
        var secondRevoked = 0;

        first.Arm(() => firstRevoked++);
        var cancellation = select.GetCancellationHandle();
        Require(cancellation.Cancel(), "cancellation handle should terminalize select");
        Require(select.IsCancelled, "cancelled terminal state");
        Require(firstRevoked == 1, "armed case revoked on cancellation");

        second.Arm(() => secondRevoked++);
        Require(secondRevoked == 1, "late-armed cancelled case revoked");
        Require(!first.TryWin() && !second.TryWin(),
            "cancelled select must not admit a winner");
        Require(!cancellation.Cancel(), "cancellation is idempotent");
    }

    private static void ConditionalCommitControlsLinearization()
    {
        using var select = new SelectArbiter(2);
        var first = select.RegisterCase(0);
        var second = select.RegisterCase(1);
        var commits = 0;
        var firstRevoked = 0;
        var secondRevoked = 0;
        first.Arm(() => firstRevoked++);
        second.Arm(() => secondRevoked++);

        Require(!first.TryWin(() =>
        {
            commits++;
            return false;
        }), "failed readiness commit cannot win");
        Require(select.Winner is null && commits == 1,
            "failed commit leaves select pending");

        var threw = false;
        try
        {
            _ = first.TryWin(() =>
            {
                commits++;
                throw new InvalidOperationException("commit failed");
            });
        }
        catch (InvalidOperationException)
        {
            threw = true;
        }
        Require(threw && select.Winner is null,
            "throwing commit leaves select pending");

        Require(second.TryWin(() =>
        {
            commits++;
            return true;
        }), "successful commit should win");
        Require(select.Winner == 1 && commits == 3,
            "successful commit publishes winner exactly once");
        Require(firstRevoked == 1 && secondRevoked == 0,
            "conditional winner revokes only loser");
    }

    private static void CleanupFailureCannotRollbackWinner()
    {
        using var select = new SelectArbiter(3);
        var first = select.RegisterCase(0);
        var second = select.RegisterCase(1);
        var third = select.RegisterCase(2);
        var thirdRevoked = 0;

        first.Arm(() => { });
        second.Arm(() => throw new InvalidOperationException("cleanup failed"));
        third.Arm(() => thirdRevoked++);

        Require(first.TryWin(), "winner remains successful despite loser cleanup failure");
        Require(select.Winner == 0, "winner remains terminal");
        Require(thirdRevoked == 1, "later loser cleanup still runs");
        Require(select.CleanupFailure is InvalidOperationException,
            "first cleanup failure retained for supervision");

        var observed = false;
        try { select.ThrowIfCleanupFailed(); }
        catch (InvalidOperationException) { observed = true; }
        Require(observed, "cleanup failure can be rethrown diagnostically");
    }

    private static void CommitCannotReenterArbiter()
    {
        using var select = new SelectArbiter(2);
        var first = select.RegisterCase(0);
        var second = select.RegisterCase(1);
        first.Arm(() => { });
        second.Arm(() => { });

        var rejected = false;
        try
        {
            _ = first.TryWin(() =>
            {
                _ = first.TryWin();
                return true;
            });
        }
        catch (InvalidOperationException error) when (
            error.Message.Contains("must not re-enter", StringComparison.Ordinal))
        {
            rejected = true;
        }

        Require(rejected && select.Winner is null,
            "reentrant commit rejected without terminalizing select");
        Require(second.TryWin(), "another case can still win after rejected reentry");
    }

    private static void MutatingCommitReentryFailsBeforeChangingTerminalState()
    {
        using var select = new SelectArbiter(2);
        var first = select.RegisterCase(0);
        var second = select.RegisterCase(1);
        var revoked = 0;
        first.Arm(() => revoked++);
        second.Arm(() => revoked++);

        void ExpectRejected(Action attempt)
        {
            var rejected = false;
            try
            {
                _ = first.TryWin(() =>
                {
                    attempt();
                    return true;
                });
            }
            catch (InvalidOperationException error) when (
                error.Message.Contains("must not re-enter", StringComparison.Ordinal))
            {
                rejected = true;
            }

            Require(rejected && select.Winner is null && !select.IsCancelled,
                "reentrant mutation must fail without terminalizing select");
            Require(revoked == 0, "rejected commit cannot revoke live cases");
        }

        ExpectRejected(() => { _ = first.TryWin(); });
        ExpectRejected(() => { _ = select.Cancel(); });
        ExpectRejected(() => { _ = select.RegisterCase(0); });
        ExpectRejected(() => first.Arm(() => { }));

        Require(second.TryWin(), "selection still makes progress after reentry rejection");
        Require(select.Winner == 1 && revoked == 1,
            "winning case commits once and revokes one loser");
    }

    private static void NestedDifferentArbitersPreserveReentryIsolation()
    {
        using var outer = new SelectArbiter(1);
        using var inner = new SelectArbiter(1);
        var outerCase = outer.RegisterCase(0);
        var innerCase = inner.RegisterCase(0);
        outerCase.Arm(() => { });
        innerCase.Arm(() => { });

        var cyclicReentryRejected = false;
        Require(outerCase.TryWin(() => innerCase.TryWin(() =>
        {
            try { _ = outer.Cancel(); }
            catch (InvalidOperationException error) when (
                error.Message.Contains("must not re-enter", StringComparison.Ordinal))
            {
                cyclicReentryRejected = true;
            }
            return true;
        })), "distinct nested arbiter commits must remain legal");
        Require(cyclicReentryRejected, "A-to-B-to-A callback reentry is forbidden");
        Require(outer.Winner == 0 && inner.Winner == 0,
            "both distinct commits settle once");
    }

    private static void DisposeCancelsLiveRegistrations()
    {
        var select = new SelectArbiter(1);
        var registration = select.RegisterCase(0);
        var revoked = 0;
        registration.Arm(() => revoked++);

        select.Dispose();
        Require(revoked == 1, "dispose revokes live case");
        Require(select.IsCancelled, "dispose terminalizes as cancellation");
        Require(!registration.TryWin(), "disposed select cannot later win");
    }

    private static void ValidationFailsClosed()
    {
        using var select = new SelectArbiter(2);
        var first = select.RegisterCase(0);

        var duplicate = false;
        try { _ = select.RegisterCase(0); }
        catch (InvalidOperationException) { duplicate = true; }
        Require(duplicate, "duplicate case rejected");

        var range = false;
        try { _ = select.RegisterCase(2); }
        catch (ArgumentOutOfRangeException) { range = true; }
        Require(range, "out-of-range case rejected");

        first.Arm(() => { });
        var doubleArm = false;
        try { first.Arm(() => { }); }
        catch (InvalidOperationException) { doubleArm = true; }
        Require(doubleArm, "double arm rejected");
    }

    // Same seven-action, depth-five oracle as the LLVM host trace test.
    private static void ExhaustiveLateArmTrace()
    {
        const int traces = 16807;
        int edges = 0;
        for (int trace = 0; trace < traces; trace++)
        {
            using var select = new SelectArbiter(2);
            var regs = new[] { select.RegisterCase(0), select.RegisterCase(1) };
            var armed = new bool[2];
            var revoked = new int[2];
            int terminal = -1; // pending; -2 cancelled; 0/1 winner
            int bits = trace;
            int commits = 0, expectedCommits = 0;
            void Check()
            {
                Require(select.Winner == (terminal >= 0 ? (int?)terminal : null), "oracle winner");
                Require(select.IsCancelled == (terminal == -2), "oracle cancellation");
                Require(commits == expectedCommits, "oracle commit callback count");
                Require(select.RetainedRevokerCount == (terminal == -1 ? armed.Count(a => a) : 0), "oracle retained revoker ownership");
                for (int i = 0; i < 2; i++)
                {
                    Require(regs[i].IsWinner == (terminal == i), "oracle identity");
                    Require(revoked[i] == (terminal != -1 && terminal != i && armed[i] ? 1 : 0),
                        "oracle revocation count");
                }
            }
            void Arm(int i)
            {
                if (armed[i]) return;
                armed[i] = true;
                regs[i].Arm(() => revoked[i]++);
            }
            for (int step = 0; step < 5; step++)
            {
                int action = bits % 7;
                bits /= 7;
                if (action < 2) Arm(action);
                else if (action < 6)
                {
                    int i = (action - 2) % 2;
                    bool succeeds = action >= 4;
                    bool pending = terminal == -1;
                    if (pending) expectedCommits++;
                    Require(regs[i].TryWin(() => { commits++; return succeeds; }) ==
                        (pending && succeeds), "oracle conditional commit");
                    if (pending && succeeds) terminal = i;
                }
                else
                {
                    bool pending = terminal == -1;
                    Require(select.Cancel() == pending, "oracle cancellation result");
                    if (pending) terminal = -2;
                }
                Check();
                edges++;
            }
            if (terminal == -1)
            {
                Require(select.Cancel(), "oracle final cancellation");
                terminal = -2;
            }
            Arm(0);
            Arm(1);
            Check();
        }
        Require(edges == 84035, "oracle transition coverage");
    }

    private static void ExhaustiveThreeCaseTrace()
    {
        const int traces = 100000;
        int edges = 0;
        for (int trace = 0; trace < traces; trace++)
        {
            using var select = new SelectArbiter(3);
            var regs = new[] { select.RegisterCase(0), select.RegisterCase(1), select.RegisterCase(2) };
            var armed = new bool[3];
            var revoked = new int[3];
            int terminal = -1; // pending; -2 cancelled; 0/1 winner
            int bits = trace;
            int commits = 0, expectedCommits = 0;
            void Check()
            {
                Require(select.Winner == (terminal >= 0 ? (int?)terminal : null), "oracle winner");
                Require(select.IsCancelled == (terminal == -2), "oracle cancellation");
                Require(commits == expectedCommits, "oracle commit callback count");
                Require(select.RetainedRevokerCount == (terminal == -1 ? armed.Count(a => a) : 0), "oracle retained revoker ownership");
                for (int i = 0; i < 3; i++)
                {
                    Require(regs[i].IsWinner == (terminal == i), "oracle identity");
                    Require(revoked[i] == (terminal != -1 && terminal != i && armed[i] ? 1 : 0),
                        "oracle revocation count");
                }
            }
            void Arm(int i)
            {
                if (armed[i]) return;
                armed[i] = true;
                regs[i].Arm(() => revoked[i]++);
            }
            for (int step = 0; step < 5; step++)
            {
                int action = bits % 10;
                bits /= 10;
                if (action < 3) Arm(action);
                else if (action < 9)
                {
                    int i = (action - 3) % 3;
                    bool succeeds = action >= 6;
                    bool pending = terminal == -1;
                    if (pending) expectedCommits++;
                    Require(regs[i].TryWin(() => { commits++; return succeeds; }) ==
                        (pending && succeeds), "oracle conditional commit");
                    if (pending && succeeds) terminal = i;
                }
                else
                {
                    bool pending = terminal == -1;
                    Require(select.Cancel() == pending, "oracle cancellation result");
                    if (pending) terminal = -2;
                }
                Check();
                edges++;
            }
            if (terminal == -1)
            {
                Require(select.Cancel(), "oracle final cancellation");
                terminal = -2;
            }
            Arm(0);
            Arm(1);
            Arm(2);
            Check();
        }
        Require(edges == 500000, "oracle transition coverage");
    }

    private static void ConcurrentCommitCancelAndLateArm()
    {
        for (int round = 0; round < 256; round++)
        {
            using var select = new SelectArbiter(3);
            var regs = new[] { select.RegisterCase(0), select.RegisterCase(1), select.RegisterCase(2) };
            var revoked = new int[3];
            int calls = 0, wins = 0, cancels = 0;
            using var start = new ManualResetEventSlim(false);
            regs[0].Arm(() => Interlocked.Increment(ref revoked[0]));
            var first = Task.Run(() => { start.Wait();
                if (regs[0].TryWin(() => { Interlocked.Increment(ref calls); return true; }))
                    Interlocked.Increment(ref wins); });
            var second = Task.Run(() => { start.Wait();
                regs[1].Arm(() => Interlocked.Increment(ref revoked[1]));
                if (regs[1].TryWin(() => { Interlocked.Increment(ref calls); return true; }))
                    Interlocked.Increment(ref wins); });
            var cancel = Task.Run(() => { start.Wait();
                if (select.Cancel()) Interlocked.Increment(ref cancels); });
            start.Set();
            Require(Task.WaitAll(new[] { first, second, cancel }, TimeSpan.FromSeconds(10)),
                "commit/cancel workers did not finish");
            regs[2].Arm(() => Interlocked.Increment(ref revoked[2]));
            Require(wins + cancels == 1 && calls == wins, "one terminal operation and callback");
            Require(select.Winner.HasValue == (wins == 1), "winner publication");
            Require(select.IsCancelled == (cancels == 1), "cancellation publication");
            Require(!select.Cancel() && !regs[2].TryWin(), "terminal stability");
            for (int i = 0; i < 3; i++)
                Require(revoked[i] == (select.Winner == i ? 0 : 1), "late/armed loser retirement");
        }
        Console.WriteLine("NET_SELECT_COMMIT_CANCEL_RACE_PASS rounds=256");
    }

    private static void WinnerRevokerReleasedOnlyOnCommit()
    {
        using var select = new SelectArbiter(2);
        var winner = select.RegisterCase(0);
        var loser = select.RegisterCase(1);
        int winnerCalls = 0, loserCalls = 0;
        winner.Arm(() => winnerCalls++); loser.Arm(() => loserCalls++);
        Require(select.RetainedRevokerCount == 2, "pending revokers retained");
        Require(!winner.TryWin(() => false) && select.RetainedRevokerCount == 2, "failed commit retains authority");
        try { winner.TryWin(() => throw new InvalidOperationException("failed")); }
        catch (InvalidOperationException e) when (e.Message == "failed") { }
        Require(select.RetainedRevokerCount == 2, "throw retains authority");
        Require(winner.TryWin() && select.RetainedRevokerCount == 0, "winner drops capture");
        Require(winnerCalls == 0 && loserCalls == 1, "only loser revoked");
        winner.Arm(() => winnerCalls++);
        Require(select.RetainedRevokerCount == 0 && !select.Cancel() && winnerCalls == 0, "late winner never retained");
        Console.WriteLine("NET_WINNER_REVOKER_RELEASE_PASS");
    }

    public static void Run()
    {
        FirstWinnerRevokesLosersExactlyOnce();
        TerminalBeforeArmRevokesLateLoser();
        CancellationRevokesArmedAndLateCases();
        ConditionalCommitControlsLinearization();
        CleanupFailureCannotRollbackWinner();
        CommitCannotReenterArbiter();
        MutatingCommitReentryFailsBeforeChangingTerminalState();
        NestedDifferentArbitersPreserveReentryIsolation();
        DisposeCancelsLiveRegistrations();
        ValidationFailsClosed();
        ExhaustiveLateArmTrace();
        ExhaustiveThreeCaseTrace();
        ConcurrentCommitCancelAndLateArm();
        WinnerRevokerReleasedOnlyOnCommit();
    }
}

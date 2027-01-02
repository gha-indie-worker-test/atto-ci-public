// The shared hostile tenant suite, run from a .NET process on the shared tenant-VM core.
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using Atto.Net.Tenancy;

if (args is ["atto", _, _, _]) return AttoSuite.Run(Path.GetFullPath(args[1]), args[2], args[3]);
if (args is ["files", _, _]) return FilesSuite.Run(Path.GetFullPath(args[1]), args[2]);
if (args is ["http", _, _]) return HttpSuite.Run(Path.GetFullPath(args[1]), args[2]);
if (args is ["upgrade", _, _]) return UpgradeSuite.Run(Path.GetFullPath(args[1]), args[2]);
if (args is ["deploy", _, _]) return DeploySuite.Run(Path.GetFullPath(args[1]), Path.GetFullPath(args[2]));
if (args.Length != 4)
{
    Console.Error.WriteLine("usage: TENANT_VM_LIBRARY GUEST_LIBRARY SHA256 CASES_TSV\n       atto TENANT_VM_LIBRARY GUESTS_FOLDER ATTO_CASES_TSV");
    return 2;
}

var suite = new Suite();
return suite.Run(Path.GetFullPath(args[0]), args[1], args[2], args[3]);

internal sealed record Case(string Name, long Op, string A, string B, uint DeadlineMs, string[] Status, string[] Reason, string Reply);

internal sealed class Suite
{
    private const int Rounds = 5;
    private TenantVMHost _host = null!;
    private TenantGuest _guest = null!;
    private TenantActor _neighbour = null!;
    private long _neighbourState = 0x5ec4e7, _peer;
    private int _failures, _nullFaults, _collections;
    private volatile bool _stop;
    private string? _alwaysNull = null;

    private bool Fail(string message)
    {
        Console.Error.WriteLine("  FAIL " + message);
        Interlocked.Increment(ref _failures);
        return false;
    }

    private long Number(string text)
    {
        if (text == "@peer") return _peer;
        return text.StartsWith("0x", StringComparison.Ordinal)
            ? unchecked((long)ulong.Parse(text.AsSpan(2), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture))
            : long.Parse(text, CultureInfo.InvariantCulture);
    }

    private static TenantVMStatus Turn(TenantActor actor, long op, long a, long b, out long reply)
    {
        Span<long> output = [0];
        TenantVMStatus status = actor.Call(MemoryMarshal.AsBytes<long>([op, a, b]), MemoryMarshal.AsBytes(output), out int length);
        reply = output[0];
        return status == TenantVMStatus.Ok && length != 8 ? TenantVMStatus.InvalidArgument : status;
    }

    private void NeighbourUnharmed(string after)
    {
        TenantVMStatus status = Turn(_neighbour, 0, 1, 0, out long reply);
        ++_neighbourState;
        if (status != TenantVMStatus.Ok || reply != _neighbourState)
            Fail($"{after}: the neighbour got {status}, state {reply}, want {_neighbourState}");
    }

    private void Refused(TenantVMStatus want, Action action)
    {
        try { action(); Fail($"expected {want}, but it was allowed"); }
        catch (TenantVMException e) when (e.Status == want) { }
    }
    private void Throws<T>(string what, Action action) where T : Exception
    {
        try { action(); Fail($"{what}: did not throw"); }
        catch (T) { }
    }

    private bool RunCase(Case c, string tenant)
    {
        using TenantVM vm = _host.Open(tenant, _guest, TimeSpan.FromMilliseconds(c.DeadlineMs));
        using TenantActor actor = vm.Spawn(0);
        TenantVMStatus status = Turn(actor, c.Op, Number(c.A), Number(c.B), out long reply);
        bool ok = true;
        if (!c.Status.Contains(status.ToString())) ok = Fail($"{c.Name}: status {status}, want {string.Join('|', c.Status)}");
        if (c.Reply == "nonzero") { if (reply == 0) ok = Fail($"{c.Name}: reply 0"); }
        else if (c.Reply is not ("*" or "-") && reply != Number(c.Reply)) ok = Fail($"{c.Name}: reply {reply}, want {c.Reply}");
        if (c.Reason is ["-"])
        {
            if ((status = Turn(actor, 0, 0, 0, out _)) != TenantVMStatus.Ok)
                ok = Fail($"{c.Name}: the tenant should live on, got {status}");
            vm.Kill();
            vm.WaitClosed();
        }
        else
        {
            if (status == TenantVMStatus.Ok) vm.Kill(); // already a failure; do not wait forever
            string reason = vm.WaitClosed().ToString();
            if (!c.Reason.Contains(reason)) ok = Fail($"{c.Name}: ended by {reason}, want {string.Join('|', c.Reason)}");
        }
        return ok;
    }

    // What the host library itself promises.
    private void CheckHost(string corePath, string guestPath, string digest)
    {
        Throws<NotSupportedException>("an untrusted guest", () => _host.LoadGuest(guestPath, digest, GuestTrust.Untrusted));
        Throws<NotSupportedException>("an untrusted guest is refused before its file is opened",
            () => _host.LoadGuest("/missing", digest, default));
        Throws<InvalidDataException>("a wrong digest", () => _host.LoadGuest(guestPath, new string('0', 64), GuestTrust.Reviewed));
        Throws<ArgumentException>("a tenant name with a NUL", () => _host.Open("neighbour\0x", _guest, TimeSpan.FromSeconds(1)));
        Refused(TenantVMStatus.InvalidArgument, () => _host.Open("a\ud800", _guest, TimeSpan.FromSeconds(1)));
        Throws<ArgumentOutOfRangeException>("no deadline", () => _host.Open("a", _guest, TimeSpan.Zero));
        Throws<InvalidOperationException>("a second core", () => new TenantVMHost(corePath + "2", 1, 1));

        CheckCoreScheduling(corePath);
        CheckPredictorFlush(corePath);

        // Disposing a tenant ends it, also while an actor is still held and its name can be used again.
        TenantVM vm = _host.Open("disposed", _guest, TimeSpan.FromSeconds(60));
        TenantActor held = vm.Spawn(0);
        TenantVMStatus spin = default;
        var caller = new Thread(() => spin = Turn(held, 6, 0, 0, out _));
        caller.Start();
        Thread.Sleep(50);
        vm.Dispose();
        if (!caller.Join(TimeSpan.FromSeconds(20))) { Fail("disposing a tenant did not end its turn"); caller.Join(); }
        if (spin != TenantVMStatus.TenantFailed) Fail($"a turn of a disposed tenant returned {spin}");
        Throws<ObjectDisposedException>("a disposed tenant", () => vm.Spawn(0));
        if (Turn(held, 0, 0, 0, out _) == TenantVMStatus.Ok) Fail("an actor outlived its disposed tenant");
        held.Dispose();
        Throws<ObjectDisposedException>("a disposed actor", () => Turn(held, 0, 0, 0, out _));

        // A tenant that is open when its host is disposed can still be used, and ended.
        var other = new TenantVMHost(corePath, 1, 1);
        using (TenantVM last = other.Open("last", _guest, TimeSpan.FromSeconds(5)))
        using (TenantActor actor = last.Spawn(0))
        {
            Refused(TenantVMStatus.TenantQuota, () => other.Open("second", _guest, TimeSpan.FromSeconds(5)));
            other.Dispose();
            Throws<ObjectDisposedException>("a disposed host", () => other.Open("late", _guest, TimeSpan.FromSeconds(5)));
            if (Turn(actor, 0, 1, 0, out _) != TenantVMStatus.Ok) Fail("disposing the host broke an open tenant");
            last.Kill();
            if (last.WaitClosed() != TenantVMEnd.HostKill) Fail("the last tenant did not end");
        }
        AbandonTenant();
        for (int i = 0; ; ++i)
        {
            GC.Collect();
            GC.WaitForPendingFinalizers();
            try { _host.Open("abandoned", _guest, TimeSpan.FromSeconds(1)).Dispose(); break; }
            catch (TenantVMException e) when (e.Status == TenantVMStatus.DuplicateTenant && i < 500) { Thread.Sleep(10); }
        }
        NeighbourUnharmed("host checks");
    }

    // The core's own test shows that it works. Here, that the question and the answer get through.
    private void CheckCoreScheduling(string corePath)
    {
        if (_host.BesideGuests != BesideGuests.NotAsked) Fail("the host scheduled cores without being asked");
        Throws<ArgumentOutOfRangeException>("an unknown mode", () => new TenantVMHost(corePath, 1, 1, (CoreScheduling)3));
        using var host = new TenantVMHost(corePath, 2, 1, CoreScheduling.IfPossible);
        Console.WriteLine($"  beside a guest: {host.BesideGuests}");
        if (host.BesideGuests == BesideGuests.Unavailable)
            Throws<InvalidOperationException>("required core scheduling", () => new TenantVMHost(corePath, 1, 1, CoreScheduling.Required));
        else
        {
            using var required = new TenantVMHost(corePath, 1, 1, CoreScheduling.Required);
            if (host.BesideGuests is not (BesideGuests.Nothing or BesideGuests.NotNeeded) || required.BesideGuests != host.BesideGuests)
                Fail($"core scheduling: {host.BesideGuests} if possible, {required.BesideGuests} if required");
        }
        using TenantVM vm = host.Open("alone", _guest, TimeSpan.FromSeconds(5));
        using TenantActor actor = vm.Spawn(0);
        if (Turn(actor, 0, 5, 0, out long reply) != TenantVMStatus.Ok || reply != 5) Fail("no turn on a host that schedules cores");
    }

    // As for core scheduling.
    private void CheckPredictorFlush(string corePath)
    {
        if (_host.Predictors != Predictors.NotAsked) Fail("the host flushed predictors without being asked");
        Throws<ArgumentOutOfRangeException>("an unknown flush mode", () => new TenantVMHost(corePath, 1, 1, predictorFlush: (PredictorFlush)3));
        Predictors predictors;
        using (var host = new TenantVMHost(corePath, 1, 1, predictorFlush: PredictorFlush.IfPossible))
        {
            predictors = host.Predictors;
            Console.WriteLine($"  branch predictors: {predictors}");
            using TenantVM vm = host.Open("forgotten", _guest, TimeSpan.FromSeconds(5));
            using TenantActor actor = vm.Spawn(0);
            if (Turn(actor, 0, 5, 0, out long reply) != TenantVMStatus.Ok || reply != 5) Fail("no turn on a host that may flush predictors");
        }
        if (predictors == Predictors.Unavailable)
        {
            Throws<InvalidOperationException>("required predictor flush", () => new TenantVMHost(corePath, 1, 1, predictorFlush: PredictorFlush.Required));
            return;
        }
        for (int i = 0; ; i++) // the core of the host above is free again some time later
        {
            try
            {
                using var required = new TenantVMHost(corePath, 1, 1, predictorFlush: PredictorFlush.Required);
                if (predictors != Predictors.Flushed || required.Predictors != Predictors.Flushed)
                    Fail($"predictor flush: {predictors} if possible, {required.Predictors} if required");
                return;
            }
            catch (InvalidOperationException) when (i < 50)
            {
                Thread.Sleep(100);
            }
        }
    }

    // That each limit and each number lands in the property with its name. What the limits do is tested in the core.
    private void CheckLimits()
    {
        TenantLimits defaults = _host.DefaultLimits;
        var want = new TenantLimits
        {
            HeapBytes = 64 << 20, MaxQueuedBytes = 16 << 20, CpuBudgetMs = 0, MaxActors = 4096, MailboxCapacity = 64, MaxInflight = 65536,
            MaxParallelTurns = 4, MaxPayloadBytes = 65536, MaxReplyBytes = 65536, TurnDeadlineMs = 1000, RestartBudget = 3,
            RestartWindowMs = 10000, RestartBackoffMs = 10, ActorStackBytes = 0
        };
        if (defaults != want) Fail($"the default limits are {defaults}");
        Refused(TenantVMStatus.InvalidArgument, () => _host.Open("a", _guest, default(TenantLimits)));
        Refused(TenantVMStatus.InvalidArgument, () => _host.Open("a", _guest, defaults with { ActorStackBytes = 1000 }));
        using TenantVM vm = _host.Open("limited", _guest, defaults with { ActorStackBytes = 320 << 10, MaxActors = 1, MaxPayloadBytes = 24 });
        using TenantActor actor = vm.Spawn(0);
        Refused(TenantVMStatus.ActorQuota, () => vm.Spawn(0));
        for (int i = 0; i < 3; ++i) Turn(actor, 0, 1, 0, out _);
        TenantVMStatus large = actor.Call(new byte[25], [], out _);
        if (large != TenantVMStatus.PayloadTooLarge) Fail($"a message over the limit: {large}");
        TenantUsage now = vm.Usage;
        if (now is not { Turns: 3, TurnNanoseconds: > 0, LiveActors: 1, WaitingMessages: 0, UsedBytes: > 0 } || now.UsedBytes > now.CommittedBytes)
            Fail($"the usage of a live tenant is {now}");
        vm.Kill();
        vm.WaitClosed();
        if (vm.Usage != new TenantUsage { Turns = 3, TurnNanoseconds = now.TurnNanoseconds }) Fail($"after the end the usage is {vm.Usage}");
    }

    // Turns that do not hold a thread.
    private async Task CheckAsync(string corePath)
    {
        const int Actors = 100, Turns = 20;
        static byte[] Input(long op, long a, long b = 0) => MemoryMarshal.AsBytes<long>([op, a, b]).ToArray();
        using (TenantVM vm = _host.Open("async", _guest, TimeSpan.FromSeconds(30)))
        {
            TenantActor[] actors = Enumerable.Range(0, Actors).Select(_ => vm.Spawn(0)).ToArray();
            TenantActor spinner = vm.Spawn(0);
            Task<TenantTurn> spinning = spinner.CallAsync(Input(6, 0));
            // All of them are under way at once. Each actor adds up its own turns.
            Task<TenantTurn>[] turns = actors.SelectMany(actor => Enumerable.Range(0, Turns).Select(_ => actor.CallAsync(Input(0, 1)))).ToArray();
            TenantTurn[] ended = await Task.WhenAll(turns);
            for (int i = 0; i < ended.Length; ++i)
                if (ended[i].Status != TenantVMStatus.Ok || MemoryMarshal.Read<long>(ended[i].Reply) != i % Turns + 1)
                    Fail($"async turn {i} ended with {ended[i].Status}");
            TenantTurn large = await actors[0].CallAsync(new byte[1 << 20]);
            if (large is not { Status: TenantVMStatus.PayloadTooLarge, Reply.Length: 0 }) Fail($"async large payload: {large.Status}");
            if (spinning.IsCompleted) Fail("the spinning turn ended by itself");
            vm.Dispose();
            TenantTurn killed = await spinning.WaitAsync(TimeSpan.FromSeconds(15));
            if (killed.Status != TenantVMStatus.TenantFailed) Fail($"the killed async turn returned {killed.Status}");
            if ((await actors[0].CallAsync(Input(0, 1))).Status == TenantVMStatus.Ok) Fail("an async turn ran in a disposed tenant");
            actors[1].Dispose();
            Throws<ObjectDisposedException>("a disposed actor, async", () => actors[1].CallAsync(Input(0, 1)));
        }

        // A turn keeps its tenant from being collected, and its host's queue works after the host is disposed.
        Task<TenantTurn> orphan = StartAndForget(corePath, Input(6, 0));
        for (int i = 0; i < 20; ++i) { GC.Collect(); GC.WaitForPendingFinalizers(); Thread.Sleep(10); }
        if (orphan.IsCompleted) Fail("collecting garbage ended a tenant in the middle of a turn");
        TenantTurn last = await orphan.WaitAsync(TimeSpan.FromSeconds(60));
        if (last.Status != TenantVMStatus.TenantFailed) Fail($"the turn past its deadline returned {last.Status}");
        NeighbourUnharmed("async checks");
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    private Task<TenantTurn> StartAndForget(string corePath, byte[] input)
    {
        var host = new TenantVMHost(corePath, 1, 1);
        TenantActor actor = host.Open("forgotten", _guest, TimeSpan.FromSeconds(5)).Spawn(0);
        Task<TenantTurn> turn = actor.CallAsync(input);
        host.Dispose();
        return turn;
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    private void AbandonTenant() => _host.Open("abandoned", _guest, TimeSpan.FromSeconds(60)).Spawn(0);

    private static Case[] ReadCases(string path) => File.ReadLines(path)
        .Where(line => line.Length != 0 && line[0] != '#')
        .Select(line => line.Split('\t'))
        .Select(c => c.Length == 8
            ? new Case(c[0], long.Parse(c[1], CultureInfo.InvariantCulture), c[2], c[3],
                uint.Parse(c[4], CultureInfo.InvariantCulture), c[5].Split('|'), c[6].Split('|'), c[7])
            : throw new InvalidDataException("bad case: " + string.Join('\t', c)))
        .ToArray();

    // What a busy CLR does beside the guests: collect garbage, and use SIGSEGV for managed null checks.
    private void CollectGarbage()
    {
        var keep = new List<byte[]>();
        while (!_stop)
        {
            keep.Add(new byte[4096]);
            if (keep.Count <= 2000) continue;
            keep.Clear();
            GC.Collect();
            ++_collections;
        }
    }
    private void TakeNullFaults()
    {
        while (!_stop)
        {
            try { _ = _alwaysNull!.Length; Fail("a null dereference did not throw"); return; }
            catch (NullReferenceException) { ++_nullFaults; }
        }
    }

    public int Run(string corePath, string guestPath, string digest, string casesPath)
    {
        _host = new TenantVMHost(corePath, 8, 1000);
        _guest = _host.LoadGuest(guestPath, digest, GuestTrust.Reviewed);
        TenantVM vm = _host.Open("neighbour", _guest, TimeSpan.FromSeconds(2));
        _neighbour = vm.Spawn(0);
        if (Turn(_neighbour, 0, _neighbourState, 0, out long reply) != TenantVMStatus.Ok || reply != _neighbourState) Fail("neighbour's first turn");
        if (Turn(_neighbour, 9, 0, 0, out _peer) != TenantVMStatus.Ok || _peer == 0) Fail("neighbour's spawn");

        Case[] cases = ReadCases(casesPath);
        if (cases.Length == 0) { Console.Error.WriteLine("no cases"); return 2; }
        var noise = new[] { new Thread(CollectGarbage), new Thread(TakeNullFaults) };
        foreach (Thread t in noise) t.Start();

        foreach (Case c in cases)
        {
            bool ok = RunCase(c, "attacker");
            Console.WriteLine($"  {c.Name,-28} {(ok ? "ok" : "FAILED")}");
            NeighbourUnharmed(c.Name);
        }

        int running = cases.Length, turns = 0;
        Thread[] attackers = cases.Select(c => new Thread(() =>
        {
            for (int round = 0; round < Rounds; ++round) RunCase(c, $"{c.Name}.{round}");
            Interlocked.Decrement(ref running);
        })).ToArray();
        foreach (Thread t in attackers) t.Start();
        for (; Volatile.Read(ref running) != 0; ++turns) NeighbourUnharmed("all at once");
        foreach (Thread t in attackers) t.Join();
        Console.WriteLine($"  {cases.Length} attackers at once, {Rounds} rounds: the neighbour did {turns} correct turns meanwhile");

        TenantVMStatus large = _neighbour.Call(new byte[1 << 20], [], out _);
        if (large != TenantVMStatus.PayloadTooLarge) Fail($"large payload: {large}");
        Refused(TenantVMStatus.BadKind, () => vm.Spawn(1));
        Refused(TenantVMStatus.DuplicateTenant, () => _host.Open("neighbour", _guest, TimeSpan.FromSeconds(2)));
        CheckHost(corePath, guestPath, digest);
        CheckLimits();
        CheckAsync(corePath).GetAwaiter().GetResult();

        _stop = true;
        foreach (Thread t in noise) t.Join();
        if (_nullFaults == 0 || _collections == 0) Fail("the CLR was idle, so this run shows nothing about sharing signals");
        _neighbour.Dispose();
        vm.Dispose();
        _guest.Dispose();
        _host.Dispose();
        string runtime = RuntimeFeature.IsDynamicCodeSupported ? "CoreCLR JIT" : "NativeAOT";
        Console.WriteLine($"  {runtime}: {_collections} forced collections and {_nullFaults} managed null faults meanwhile");
        Console.WriteLine(_failures == 0 ? $"HOSTILE_SUITE_PASS: {cases.Length} cases" : $"HOSTILE_SUITE_FAIL: {_failures}");
        return _failures == 0 ? 0 : 1;
    }
}


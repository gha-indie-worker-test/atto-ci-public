// The .NET form of tests/event_sourced_service_v1_host.cpp in atto-source.llvm, so its tests
// for killed processes and power cuts can run EventSourcedServiceV1. In the tests of
// atto-eventlog.rs, DATABASE is a directory with journal.conf, for a journal on five nodes.
//   host check DIRECTORY          runs all checks and prints one line for each
//   host run DATABASE ACTORS      moves money in every account until it is killed, and prints
//                                 "open|ack|lost ACCOUNT COMMANDS BALANCE"
//   host settle DATABASE ACTORS   only sends the effects that are left, and then ends
using System.Runtime.InteropServices;
using Ores.Net.Runtime;
using Ores.Net.Runtime.EventSourcing;
using static Atto.Generated.EventSourced_BankAccount;
using Bank = Ores.Net.Runtime.EventSourcing.EventSourcedAsyncActorV1<
    Atto.Generated.EventSourced_BankAccount.Account, Atto.Generated.EventSourced_BankAccount.Command, Atto.Generated.EventSourced_BankAccount.Receipt>;
using Reply = Ores.Net.Runtime.EventSourcing.EventSourcedReplyV1<Atto.Generated.EventSourced_BankAccount.Account>;
using Status = Ores.Net.Runtime.EventSourcing.EventSourcedStatusV1;
using Together = Ores.Net.Runtime.EventSourcing.EventSourcedTransactionReplyV1;

switch (args)
{
    case ["check", var directory]:
        await Checks.RunAsync(directory);
        return 0;
    case ["run" or "settle", var file, var count]:
        await Workload.RunAsync(file, int.Parse(count), commands: args[0] == "run");
        return 0;
    default:
        return 64;
}

/// <summary>One carrier for actors, and the one of the storage actor.</summary>
internal sealed class Host : IAsyncDisposable
{
    public readonly ActorRuntime Runtime = new(new() { Dispatcher = new() { SharedWorkers = 1, PrivateWorkers = 1, UntrustedWorkers = 1 } });
    public readonly EventSourcedStoreV1 Store;
    public readonly EventSourcedServiceV1 Service;

    public static bool OnNodes(string file) => File.Exists(Path.Combine(file, "journal.conf"));

    public Host(string file, int queue = 1024)
    {
        Store = OnNodes(file) ? EventSourcedStoreV1.OpenNodes(file) : new(file, "tenant-a");
        Service = new(Runtime, Store, queue);
    }
    public Task<Bank> Open(string key) => OpenAsync(Service, key);

    public async ValueTask DisposeAsync()
    {
        await Service.DisposeAsync();
        await Runtime.DisposeAsync();
        Store.Dispose();
    }
}

internal static class Workload
{
    public static async Task RunAsync(string file, int count, bool commands)
    {
        await using var host = new Host(file);
        var collector = await host.Open("collector");
        await collector.SubmitAsync("open", new Command.Open { owner = "collector" });
        var names = Enumerable.Range(0, count).Select(i => $"account-{i}").ToArray();
        var accounts = await Task.WhenAll(names.Select(host.Open));
        // The driver counts lines before it kills, so these come first.
        foreach (var (name, account) in names.Zip(accounts)) Console.WriteLine($"open {name} {Done(account)} {account.State.balance}");
        await Task.WhenAll(names.Zip(accounts, (name, account) => Task.Run(() => AccountAsync(name, account))));

        // The event type is stored with the first command, so that one ends at version 2.
        static long Done(Bank account) => Math.Max(account.Version - 1, 0);

        async Task AccountAsync(string name, Bank account)
        {
            var done = Done(account);
            var sent = SendAsync(account, Task.CompletedTask);
            while (commands)
            {
                var n = done + 1;
                var reply = await account.SubmitAsync($"op-{n}",
                    n == 1 ? new Command.Open { owner = name } : n % 3 != 0 ? new Command.Deposit { amount = n } : new Command.Withdraw { amount = 1 });
                if (reply.Status is Status.OutcomeUnknown or Status.Unavailable or Status.Stale)
                {
                    // The journal failed. The driver decides if that is right.
                    Console.Error.WriteLine($"{name}: {reply.Detail}");
                    Console.WriteLine($"lost {name} {n} 0");
                    await Task.Delay(Timeout.Infinite);
                }
                Checks.Is(reply, Status.Committed, n + 1);
                Console.WriteLine($"ack {name} {n} {reply.State!.balance}");
                done = n;
                sent = SendAsync(account, sent);
            }
            await sent;
        }

        // The collector adds up what the accounts withdraw. It knows an effect by its ID, so it counts it once.
        async Task SendAsync(Bank account, Task before)
        {
            var effects = account.TakeEffects();
            await before;
            foreach (var effect in effects)
            {
                var stored = await collector.SubmitAsync(effect.Id, new Command.Deposit { amount = effect.Value.amount });
                if (stored.Status == Status.Committed && (await account.ConfirmAsync(effect)).Status == Status.Committed) continue;
                if (!commands) throw new InvalidOperationException("an effect is lost: " + stored.Detail);
                await Task.Delay(Timeout.Infinite); // The disk failed.
            }
        }
    }
}

internal static class Checks
{
    public static async Task RunAsync(string directory)
    {
        // On nodes, nobody can take an actor from an owner that is there, and no local disk fails.
        (string Name, bool Nodes, Func<string, Task> Run)[] checks =
        [
            ("other actors run while one waits for the disk", true, OtherActorsRun),
            ("an actor takes one command at a time, in order", true, OneAtATime),
            ("a full queue refuses", true, FullQueue),
            ("a closed actor finishes its queue and can open again", true, Closed),
            ("only the newest owner writes", false, NewestOwner),
            ("effects are sent until they are confirmed", false, Effects),
            ("many callers share an actor", true, ManyCallers),
            ("closing the service finishes the queues", true, ClosedService),
            ("a runtime that ends first answers everybody", true, EndedRuntimes),
            ("an actor that cannot start says why", false, CannotStart),
            ("transactions that share actors all finish", true, Transactions),
            ("a transaction waits in every queue, or in none", true, TransactionQueues),
            ("a runtime that ends first answers transactions", true, EndedTransactions),
            ("an actor with a new owner stops a transaction", false, TransactionOwners),
        ];
        for (var i = 0; i < checks.Length; i++)
        {
            var file = $"{directory}/check-{i}.db";
            if (!checks[i].Nodes && Host.OnNodes(file)) continue;
            await checks[i].Run(file).WaitAsync(TimeSpan.FromMinutes(2));
            Console.WriteLine("ok " + checks[i].Name);
        }
    }

    public static void That(bool holds, string what)
    {
        if (!holds) throw new InvalidOperationException("not true: " + what);
    }
    public static void Is(Reply reply, Status status, long version, bool duplicate = false) =>
        That(reply.Status == status && reply.Version == version && reply.Duplicate == duplicate, $"{status} {version} {duplicate}, but {reply}");

    private static Command Opening(string owner) => new Command.Open { owner = owner };
    private static Command Deposit(long amount) => new Command.Deposit { amount = amount };
    private static Command Withdraw(long amount) => new Command.Withdraw { amount = amount };

    /// <summary>Holds the disk before this command is written. Dispose lets it go.</summary>
    private sealed class Gate : IDisposable
    {
        public Gate(string operation) => TestLibrary.Gate(operation);
        public static async Task Held()
        {
            while (TestLibrary.Held() == 0) await Task.Delay(1);
        }
        public void Dispose() => TestLibrary.Gate("");
    }

    private static async Task OtherActorsRun(string file)
    {
        await using var host = new Host(file);
        var (ada, bob) = (await host.Open("ada"), await host.Open("bob"));
        Is(await ada.SubmitAsync("open", Opening("Ada")), Status.Committed, 2);
        var (pings, all) = (0, new TaskCompletionSource());
        var plain = host.Runtime.Spawn(ActorKind.Shared, (_, _) => { if (++pings == 1000) all.SetResult(); });
        Task<Reply> slow, queued;
        using (new Gate("slow"))
        {
            slow = ada.SubmitAsync("slow", Deposit(5));
            await Gate.Held();
            queued = bob.SubmitAsync("open", Opening("Bob"));
            // The only carrier for actors is free while the disk is busy.
            for (var i = 0; i < 1000; i++) host.Runtime.Send(plain, default);
            await all.Task;
            That(!slow.IsCompleted && !queued.IsCompleted, "nothing is answered before it is on disk");
        }
        Is(await slow, Status.Committed, 3);
        Is(await queued, Status.Committed, 2);
        That(host.Runtime.StartedCarrierThreads == 2, $"two threads, but {host.Runtime.StartedCarrierThreads}");
    }

    private static async Task OneAtATime(string file)
    {
        await using var host = new Host(file);
        var account = await host.Open("ada");
        var open = account.SubmitAsync("open", Opening("Ada"));
        var deposits = Enumerable.Range(0, 50).Select(i => account.SubmitAsync($"d{i}", Deposit(1))).ToArray();
        Is(await open, Status.Committed, 2);
        for (var i = 0; i < deposits.Length; i++)
        {
            var reply = await deposits[i];
            Is(reply, Status.Committed, i + 3);
            That(reply.State!.balance == i + 1, "the balance after each command");
        }
        That(account.State == new Account { owner = "Ada", balance = 50 } && account.Version == 52, "the state after the last reply");
        Is(await account.SubmitAsync("d0", Deposit(1)), Status.Committed, 3, duplicate: true);
        That((await account.SubmitAsync("d0", Deposit(2))).Status == Status.Conflict, "another command with the same ID");
        foreach (var duplicate in new[] { false, true })
        {
            var refused = await account.SubmitAsync("w", Withdraw(1000));
            That(refused.Status == Status.Refused && refused.Detail == "not enough money" && refused.Duplicate == duplicate && !refused.HasState, "a refusal");
        }
        That((await account.SubmitEncodedAsync("bad", new byte[] { 9 })).Status == Status.Fault, "bytes that are no command");
    }

    private static async Task FullQueue(string file)
    {
        await using var host = new Host(file, queue: 3);
        var account = await host.Open("ada");
        Task<Reply> first;
        Task<Reply>[] queued;
        using (new Gate("open"))
        {
            first = account.SubmitAsync("open", Opening("Ada"));
            await Gate.Held();
            queued = [.. Enumerable.Range(0, 3).Select(i => account.SubmitAsync($"d{i}", Deposit(1)))];
            var full = await account.SubmitAsync("d3", Deposit(1));
            That(full.Status == Status.Unavailable && full.Detail == "FULL", "a fourth command does not wait");
        }
        Is(await first, Status.Committed, 2);
        for (var i = 0; i < 3; i++) Is(await queued[i], Status.Committed, i + 3);
        Is(await account.SubmitAsync("d3", Deposit(1)), Status.Committed, 6);
    }

    private static async Task Closed(string file)
    {
        await using var host = new Host(file);
        var account = await host.Open("ada");
        var open = account.SubmitAsync("open", Opening("Ada"));
        var last = account.SubmitAsync("d", Deposit(7));
        var (one, two) = (account.DisposeAsync(), account.DisposeAsync());
        var late = await account.SubmitAsync("late", Deposit(1));
        That(late.Status == Status.Unavailable && late.Detail == "CLOSED", "a closed actor takes nothing");
        await one;
        await two;
        That(open.IsCompleted && last.IsCompleted, "the queue is finished");
        Is(await last, Status.Committed, 3);
        var again = await host.Open("ada");
        That(again.Version == 3 && again.State.balance == 7 && again.Epoch > account.Epoch, "the next owner has everything");
    }

    private static async Task NewestOwner(string file)
    {
        await using var host = new Host(file);
        var old = await host.Open("ada");
        Is(await old.SubmitAsync("open", Opening("Ada")), Status.Committed, 2);
        var now = await host.Open("ada");
        That((await old.SubmitAsync("d", Deposit(1))).Status == Status.Stale, "the old owner hears it");
        That((await old.SubmitAsync("e", Deposit(1))).Status == Status.Unavailable, "the old owner is stopped");
        Is(await now.SubmitAsync("d", Deposit(1)), Status.Committed, 3);
    }

    private static async Task Effects(string file)
    {
        await using var host = new Host(file);
        var old = await host.Open("ada");
        await old.SubmitAsync("open", Opening("Ada"));
        await old.SubmitAsync("in", Deposit(10));
        await old.SubmitAsync("out-1", Withdraw(3));
        await old.SubmitAsync("out-2", Withdraw(4));
        var sent = old.TakeEffects();
        That(sent.Count == 2 && sent[0].Value == new Receipt { owner = "Ada", amount = 3, balance = 7 } && sent[1].Operation == "out-2", "two effects");
        That(old.TakeEffects().Count == 0, "one owner gives an effect once");
        That((await old.ConfirmAsync(sent[0])).Status == Status.Committed, "the first is stored");
        // The next owner gives the other one again, with the same ID.
        var now = await host.Open("ada");
        var again = now.TakeEffects();
        That(again.Count == 1 && again[0].Id == sent[1].Id && again[0].Value == sent[1].Value, "the second comes again");
        That((await old.ConfirmAsync(sent[1])).Status == Status.Stale, "an old owner cannot confirm");
        That((await now.ConfirmAsync(again[0])).Status == Status.Committed, "the second is stored");
        That((await host.Open("ada")).TakeEffects().Count == 0, "nothing is left");
    }

    private static async Task ManyCallers(string file)
    {
        await using var host = new Host(file);
        var account = await host.Open("ada");
        await account.SubmitAsync("open", Opening("Ada"));
        // These need no disk, so the queue gets empty and starts again all the time.
        await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(async () =>
        {
            for (var i = 0; i < 20_000; i++)
                That((await account.SubmitEncodedAsync("bad", new byte[] { 9 })).Status == Status.Fault, "each call gets its own answer");
        })));
        var replies = await Task.WhenAll(Enumerable.Range(0, 8).Select(caller => Task.Run(async () =>
        {
            var versions = new List<long>();
            for (var i = 0; i < 20; i++) versions.Add((await account.SubmitAsync($"{caller}-{i}", Deposit(1))).Version);
            That(versions.SequenceEqual(versions.Order()), "one caller's commands stay in order");
            return versions;
        })));
        That(replies.SelectMany(version => version).Order().SequenceEqual(Enumerable.Range(3, 160).Select(version => (long)version)), "each command has its own version");
        That(account.State.balance == 160, "each command counts once");
    }

    private static async Task ClosedService(string file)
    {
        var host = new Host(file);
        var accounts = await Task.WhenAll(new[] { "a", "b", "c", "d" }.Select(host.Open));
        var replies = accounts.SelectMany(account => Enumerable.Range(0, 20).Select(i => account.SubmitAsync($"d{i}", Deposit(1)))).ToArray();
        await host.DisposeAsync();
        That(replies.All(reply => reply.IsCompletedSuccessfully && reply.Result.Status == Status.Committed), "everything that was accepted is stored");
        That((await accounts[0].SubmitAsync("late", Deposit(1))).Detail == "CLOSED", "nothing more is accepted");
        try { await host.Open("a"); }
        catch (ObjectDisposedException) { return; }
        That(false, "no actor opens any more");
    }

    // Who notices the end first differs between rounds.
    private static async Task EndedRuntimes(string file)
    {
        var rounds = new List<(Status Wrote, int Committed, int Unknown, int Refused)>();
        for (var round = 0; round < (Host.OnNodes(file) ? 6 : 20); round++) // A round takes seconds on nodes.
            rounds.Add(await EndedRuntime(Host.OnNodes(file) ? file : $"{file}-{round}", $"ada-{round}", others: round % 2 == 0));
        // Often storage has got nothing for the first refused command, and then the answer must say so.
        That(rounds.Any(round => round is { Wrote: Status.Committed, Unknown: 0, Refused: > 0 }), "an exact refusal in " + string.Join(' ', rounds));
        Console.WriteLine("written, waiting commands stored, unknown, refused: " + string.Join(' ', rounds));
    }

    private static async Task<(Status Wrote, int Committed, int Unknown, int Refused)> EndedRuntime(string file, string key, bool others)
    {
        var host = new Host(file);
        var (ada, bob) = (await host.Open(key), await host.Open(key + "-other"));
        await ada.SubmitAsync("open", Opening("Ada"));
        Task<Reply> writing, other = Task.FromResult(default(Reply)!);
        Task<Reply>[] queued;
        Task ended;
        using (new Gate("d"))
        {
            writing = ada.SubmitAsync("d", Deposit(3));
            await Gate.Held();
            queued = [.. Enumerable.Range(0, 50).Select(i => ada.SubmitAsync($"e-{i}", Deposit(4)))];
            // Keeps storage busy after the first one.
            if (others) other = bob.SubmitAsync("open", Opening("Bob"));
            ended = Task.Factory.StartNew(host.Runtime.Dispose, TaskCreationOptions.LongRunning);
            await Task.Delay(50);
        }
        await ended;
        // Everybody gets an answer, and it is true.
        var wrote = (await writing).Status;
        var waited = (await Task.WhenAll(queued)).Select(reply => reply.Status).ToArray();
        await other;
        That(wrote is Status.Committed or Status.OutcomeUnknown, $"the command that was written, but {wrote}");
        var committed = waited.TakeWhile(status => status == Status.Committed).Count();
        var unknown = waited.Skip(committed).TakeWhile(status => status == Status.OutcomeUnknown).Count();
        That(unknown <= (wrote == Status.Committed ? 1 : 0) && (committed == 0 || wrote == Status.Committed)
            && waited.Skip(committed + unknown).All(status => status == Status.Unavailable), $"{wrote}, then {string.Join(' ', waited)}");
        var late = await ada.SubmitAsync("f", Deposit(1));
        That(late.Status == Status.Unavailable && late.Detail == "STOPPED", $"nothing is accepted any more, but {late}");
        await host.Service.DisposeAsync();
        host.Store.Dispose();

        await using var next = new Host(file);
        var again = await next.Open(key);
        var stored = again.Version - 3;
        That(stored >= committed && stored <= committed + unknown, $"{stored} are stored, {committed} and maybe {unknown} should be");
        Is(await again.SubmitAsync("d", Deposit(3)), Status.Committed, 3, duplicate: true);
        for (var i = 0; i < queued.Length; i++) Is(await again.SubmitAsync($"e-{i}", Deposit(4)), Status.Committed, 4 + i, duplicate: i < stored);
        return (wrote, committed, unknown, waited.Length - committed - unknown);
    }

    private static EventSourcedCommandV1[] Transfer(Bank from, Bank to, long amount) => [from.Command(Withdraw(amount)), to.Command(Deposit(amount))];
    private static void Is(Together reply, Status status, int? part = null, string detail = "", bool? duplicate = null) =>
        That(reply.Status == status && reply.Part == part && reply.Detail == detail
            && (duplicate is null ? reply.Replies.Count == 0 : reply.Replies.All(one => one.Duplicate == duplicate && one.Status == status)), $"{status} {part} {detail} {duplicate}, but {reply}");

    private static async Task Transactions(string file)
    {
        await using var host = new Host(file);
        var accounts = await Task.WhenAll(Enumerable.Range(0, 4).Select(i => host.Open($"a{i}")));
        foreach (var account in accounts)
        {
            await account.SubmitAsync("open", Opening("A"));
            await account.SubmitAsync("in", Deposit(1000));
        }
        // Each caller has another order of the same accounts, and single commands come between.
        await Task.WhenAll(Enumerable.Range(0, 8).Select(caller => Task.Run(async () =>
        {
            for (var i = 0; i < 12; i++)
            {
                var (from, to) = (accounts[(caller + i) % 4], accounts[(caller + i + 1 + i % 3) % 4]);
                var alone = to.SubmitAsync($"alone-{caller}-{i}", Deposit(1));
                Is(await host.Service.CommitAsync($"t-{caller}-{i}", Transfer(from, to, 1)), Status.Committed, duplicate: false);
                That(alone.IsCompleted && (await alone).Status == Status.Committed, "the command before it came first");
            }
        })));
        That(accounts.Sum(account => account.State.balance) == 4000 + 96, "no money is lost");

        var (ada, bob) = (accounts[0], accounts[1]);
        ada.TakeEffects();
        long before = ada.State.balance, other = bob.State.balance;
        var done = await host.Service.CommitAsync("t", Transfer(ada, bob, 5));
        Is(done, Status.Committed, duplicate: false);
        That(ada.State.balance == before - 5 && bob.State.balance == other + 5 && done.Replies[0].Version == ada.Version, "the states after the reply");
        That(ada.TakeEffects() is [{ Operation: "t" }], "its effects are there");
        Is(await host.Service.CommitAsync("t", [.. Transfer(ada, bob, 5).Reverse()]), Status.Committed, duplicate: true);
        Is(await host.Service.CommitAsync("t", Transfer(ada, bob, 6)), Status.Conflict, 0, "OPERATION_CONFLICT");
        for (var i = 0; i < 2; i++) Is(await host.Service.CommitAsync("no", Transfer(ada, bob, 1_000_000)), Status.Refused, 0, "not enough money", duplicate: i == 1);
        That(ada.State.balance == before - 5 && bob.State.balance == other + 5 && ada.TakeEffects().Count == 0, "a refusal changes nothing");
        Is(await host.Service.CommitAsync("f", Transfer(ada, ada, 1)), Status.Fault, 1, "SAME_ACTOR_TWICE");
        Is(await host.Service.CommitAsync("f"), Status.Fault, null, "INVALID_TRANSACTION");
        var bad = await host.Service.CommitAsync("f", ada.Command(Deposit(1)), bob.EncodedCommand(new byte[] { 9 }));
        That(bad is { Status: Status.Fault, Part: 1, Replies.Count: 0 } && bad.Detail.StartsWith("INVALID_COMMAND", StringComparison.Ordinal), $"a fault, but {bad}");
        Is(await host.Service.CommitAsync("f", Transfer(ada, bob, 1)), Status.Committed, duplicate: false);
        await using var second = new EventSourcedServiceV1(host.Runtime, host.Store);
        Is(await second.CommitAsync("g", Transfer(ada, bob, 1)), Status.Fault, 0, "DIFFERENT_STORES");
    }

    private static async Task TransactionQueues(string file)
    {
        await using var host = new Host(file, queue: 2);
        var (ada, bob, eve) = (await host.Open("ada"), await host.Open("bob"), await host.Open("eve"));
        foreach (var account in new[] { ada, bob, eve }) await account.SubmitAsync("in", Deposit(10));
        Task<Together> moving;
        Task<Reply> after, more, free;
        using (new Gate("t"))
        {
            moving = host.Service.CommitAsync("t", Transfer(ada, bob, 4));
            await Gate.Held();
            after = bob.SubmitAsync("after", Withdraw(14));
            more = bob.SubmitAsync("more", Deposit(1));
            // Ada has room, and Bob has not. So Ada must not wait for this one.
            Is(await host.Service.CommitAsync("full", Transfer(ada, bob, 1)), Status.Unavailable, 1, "FULL");
            free = ada.SubmitAsync("free", Deposit(1));
            That((await ada.SubmitAsync("g", Deposit(1))).Detail == "FULL", "the one that was refused has its place until its turn");
            That(!moving.IsCompleted && !after.IsCompleted && !free.IsCompleted, "both wait for the transaction");
        }
        Is(await moving, Status.Committed, duplicate: false);
        That((await after).State is { balance: 0 }, "the next command sees the transaction");
        That((await more).State is { balance: 1 }, "and then the one after it");
        That((await free).State is { balance: 7 }, "Ada goes on after the one that was refused");
        // After a reply there is room again, every time.
        for (var i = 0; i < 20; i++)
        {
            Is(await host.Service.CommitAsync($"u-{i}", [.. Transfer(ada, eve, 1), .. Transfer(eve, ada, 1)]), Status.Fault, 2, "SAME_ACTOR_TWICE");
            Is(await host.Service.CommitAsync($"v-{i}", i % 2 == 0 ? Transfer(ada, eve, 1) : Transfer(eve, ada, 1)), Status.Committed, duplicate: false);
            var all = new[] { ada, eve }.SelectMany(account => Enumerable.Range(0, 3).Select(n => account.SubmitAsync($"{n}-{i}", Deposit(1)))).ToArray();
            foreach (var one in all) That((await one).Status == Status.Committed, "one runs, and two wait");
        }
        // A closed actor finishes the transactions that it has.
        var last = host.Service.CommitAsync("last", Transfer(ada, eve, 1));
        await eve.DisposeAsync();
        Is(await last, Status.Committed, duplicate: false);
        Is(await host.Service.CommitAsync("late", Transfer(ada, eve, 1)), Status.Unavailable, 1, "CLOSED");
        That((await ada.SubmitAsync("on", Deposit(1))).Status == Status.Committed, "Ada goes on");
    }

    private static async Task EndedTransactions(string file)
    {
        for (var round = 0; round < (Host.OnNodes(file) ? 4 : 20); round++)
        {
            var (database, key) = (Host.OnNodes(file) ? file : $"{file}-{round}", $"ada-t-{round}");
            var host = new Host(database);
            var (ada, bob) = (await host.Open(key), await host.Open(key + "-other"));
            await ada.SubmitAsync("in", Deposit(100));
            await bob.SubmitAsync("in", Deposit(100));
            Task<Together>[] moves;
            Task<Reply> alone;
            Task ended;
            using (new Gate("t-0"))
            {
                moves = [.. Enumerable.Range(0, 20).Select(i => host.Service.CommitAsync($"t-{i}", Transfer(i % 2 == 0 ? ada : bob, i % 2 == 0 ? bob : ada, 7)))];
                await Gate.Held();
                alone = ada.SubmitAsync("alone", Deposit(1));
                ended = Task.Factory.StartNew(host.Runtime.Dispose, TaskCreationOptions.LongRunning);
                await Task.Delay(round * 3);
            }
            await ended;
            var statuses = (await Task.WhenAll(moves)).Select(reply => reply.Status).ToArray();
            await alone;
            var committed = statuses.TakeWhile(status => status == Status.Committed).Count();
            var unknown = statuses.Skip(committed).TakeWhile(status => status == Status.OutcomeUnknown).Count();
            That(unknown <= 1 && committed + unknown > 0 && statuses.Skip(committed + unknown).All(status => status == Status.Unavailable), string.Join(' ', statuses));
            // Ada may not have heard yet that the runtime has ended. Then the reply names nobody.
            var late = await host.Service.CommitAsync("late", Transfer(ada, bob, 1));
            That(late is { Status: Status.Unavailable, Part: null or 0, Detail: "STOPPED", Replies.Count: 0 }, $"nothing is accepted any more, but {late}");
            await host.Service.DisposeAsync();
            host.Store.Dispose();

            await using var next = new Host(database);
            (ada, bob) = (await next.Open(key), await next.Open(key + "-other"));
            long stored = bob.Version - 2;
            That(stored >= committed && stored <= committed + unknown, $"{stored} are stored, {committed} and maybe {unknown} should be");
            That(ada.State.balance + bob.State.balance - (ada.Version - 2 - stored) == 200, "both halves or none");
            for (var i = 0; i < moves.Length; i++)
                Is(await next.Service.CommitAsync($"t-{i}", Transfer(i % 2 == 0 ? ada : bob, i % 2 == 0 ? bob : ada, 7)), Status.Committed, duplicate: i < stored);
        }
    }

    private static async Task TransactionOwners(string file)
    {
        await using var host = new Host(file);
        var (ada, bob) = (await host.Open("ada"), await host.Open("bob"));
        await ada.SubmitAsync("in", Deposit(10));
        var now = await host.Open("bob");
        Is(await host.Service.CommitAsync("t", Transfer(ada, bob, 1)), Status.Stale, 1, "STALE_EPOCH");
        Is(await host.Service.CommitAsync("t", Transfer(ada, bob, 1)), Status.Unavailable, 1, "STALE_EPOCH");
        Is(await host.Service.CommitAsync("t", Transfer(ada, now, 1)), Status.Committed, duplicate: false);
        // The disk fails for good: nobody knows what it has, so both stop.
        TestLibrary.Fail(3, 1);
        Is(await host.Service.CommitAsync("u", Transfer(ada, now, 1)), Status.OutcomeUnknown, null, "COMMIT_FAILED");
        foreach (var account in new[] { ada, now }) That((await account.SubmitAsync("next", Deposit(1))).Status == Status.Unavailable, "both have stopped");
        Is(await host.Service.CommitAsync("u", Transfer(await host.Open("ada"), await host.Open("bob"), 1)), Status.Committed, duplicate: true);
    }

    private static async Task CannotStart(string file)
    {
        await using (var host = new Host(file))
        {
            foreach (var key in new[] { "", "\n" })
            {
                try { await host.Open(key); }
                catch (EventSourcedExceptionV1 error) when (error.Code == "INVALID_NAME") { continue; }
                That(false, "an invalid key is refused");
            }
            TestLibrary.Fail(1, 0);
            try
            {
                await host.Open("ada");
                That(false, "the disk failed");
            }
            catch (EventSourcedExceptionV1) { }
            Is(await (await host.Open("ada")).SubmitAsync("open", Opening("Ada")), Status.Committed, 2);
        }
    }
}

/// <summary>What tests/event_sourced_host_library.cpp adds to the library.</summary>
internal static partial class TestLibrary
{
    [LibraryImport("atto_event_sourced", EntryPoint = "atto_event_sourced_test_fail")]
    internal static partial void Fail(int count, int hide);
    [LibraryImport("atto_event_sourced", EntryPoint = "atto_event_sourced_test_gate", StringMarshalling = StringMarshalling.Utf8)]
    internal static partial void Gate(string operation);
    [LibraryImport("atto_event_sourced", EntryPoint = "atto_event_sourced_test_held")]
    internal static partial int Held();
}

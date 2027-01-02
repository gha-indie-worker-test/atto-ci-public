// Saved general actors: receive(ActorMail<String>), String, int and bool state,
// several outputs per message, and receives that wait. The actor is ledger.atto
// in several versions, compiled. Its state lists every message it handled, so a
// message that was lost, repeated or reordered shows in what it sends.
// gauge.atto keeps enums, shelf.atto arrays, and notes.atto text and doubles in arrays.
// Arguments: [kills [seed]], or a part of the names of the checks to run.
// `crash FILE` is for tests/saved_actor_host_v1.mjs of atto-source.llvm, whose own host uses the same file in turn.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Ores.Net.Runtime.Deploy;
using Ores.Net.Runtime.Http;
using Durable = Ores.Net.Runtime.Deploy.AttoDurableStatusV1;
using Key = Ores.Net.Runtime.Deploy.AttoDurableKeyStateV1;
using Resume = Ores.Net.Runtime.Deploy.AttoDurableResumeV1;

if (args is ["--child", var file, var log, var messages, var versions])
    await Checks.ChildAsync(file, log, int.Parse(messages), versions);
else if (args is ["--share", var name, var common])
    await Checks.ShareShardsAsync(name, common);
// KILLS COMMAND...: the command starts another backend's process with the same arguments, NAME FILE.
else if (args is ["--shared-with", var count, .. { Length: > 0 } also])
    await Checks.ShareWithAsync(int.Parse(count), also);
else if (args is ["crash", var shared])
    await Checks.ShareAsync(shared);
else if (args is [var only] && !int.TryParse(only, out _))
    await Checks.RunAsync(0, 0, only);
else
    await Checks.RunAsync(args.Length > 0 ? int.Parse(args[0]) : 20, args.Length > 1 ? int.Parse(args[1]) : Environment.TickCount);

internal static partial class Checks
{
    private static readonly SourceActorVersion V1 = LedgerV1.ProgramActors.Versions.Single(), V2 = LedgerV2.ProgramActors.Versions.Single(),
        OneWay = LedgerOneWay.ProgramActors.Versions.Single(), Fails = LedgerFails.ProgramActors.Versions.Single(),
        Numbers = LedgerNumbers.ProgramActors.Versions.Single(), WithInit = LedgerInit.ProgramActors.Versions.Single(),
        StartFails = LedgerStartFails.ProgramActors.Versions.Single(), Mixed = LedgerMixed.ProgramActors.Versions.Single(),
        Gauge = LedgerGaugeV1.ProgramActors.Versions.Single(), GaugeMore = LedgerGaugeMore.ProgramActors.Versions.Single(),
        GaugeTone = LedgerGaugeTone.ProgramActors.Versions.Single(), GaugeChanged = LedgerGaugeChanged.ProgramActors.Versions.Single(),
        Shelf = LedgerShelfV1.ProgramActors.Versions.Single(), ShelfMore = LedgerShelfMore.ProgramActors.Versions.Single(),
        Echo = LedgerEcho.ProgramActors.Versions.Single(),
        Declared = LedgerDeclared.ProgramActors.Versions.Single(), DeclaredSerial = LedgerDeclaredSerial.ProgramActors.Versions.Single(),
        ShelfRow = LedgerShelfRow.ProgramActors.Versions.Single(), ShelfUnit = LedgerShelfUnit.ProgramActors.Versions.Single(),
        Notes = LedgerNotesV1.ProgramActors.Versions.Single(), NotesMore = LedgerNotesMore.ProgramActors.Versions.Single(),
        NotesRow = LedgerNotesRow.ProgramActors.Versions.Single();
    private static string _folder = "";
    private static int _files;

    private static void Require(bool condition, string label) { if (!condition) throw new Exception("saved general actors: " + label); }
    private static void Equal<T>(T expected, T actual, string label) =>
        Require(EqualityComparer<T>.Default.Equals(expected, actual), $"{label}: expected {expected}, got {actual}");
    private static void Same(IEnumerable<string> expected, IEnumerable<string> actual, string label) =>
        Equal(string.Join(' ', expected), string.Join(' ', actual), label);
    private static T Refused<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T refused) { return refused; }
        throw new Exception("saved general actors: not refused: " + label);
    }

    private static async Task<T> RefusedAsync<T>(Func<Task> action, string label) where T : Exception
    {
        try { await action(); }
        catch (T refused) { return refused; }
        throw new Exception("saved general actors: not refused: " + label);
    }

    private static string NewFile() => Path.Combine(_folder, $"{_files++}.db");

    /// <summary>What a key sends for these messages, if each is handled once and in order.</summary>
    private static string[] Outputs(params string[] texts) => texts.SelectMany((text, i) => new[] {
        $"m{i + 1}/0=start,{string.Concat(texts.Take(i + 1).Select(one => one + ","))}", $"m{i + 1}/1={i + 1}", $"m{i + 1}/2={i % 2 == 0}" }).ToArray();

    private sealed class Host : IAsyncDisposable
    {
        private readonly AttoSqliteActorStoreV1 _store;
        private readonly AttoDurableActorRuntimeV1 _actors;
        public readonly AttoDurableKeyedActorsV1 Table;
        public readonly ConcurrentQueue<(string Key, string Output)> Out = new();
        public Action<string, string>? OnOutput;

        private Host(string file, AttoDurableActorRuntimeV1 actors, int shards, SourceActorVersion[] nodes, SourceActorVersion? newer, TimeSpan? remember, AttoDurableShareV1? share, int idleKeys)
        {
            (_store, _actors) = (new(file), actors);
            Table = new(_store, "tenant", "test", nodes[0].Name, shards, nodes.Select((code, i) => actors.Node("ab"[i].ToString(), code)).ToArray(),
                (key, id, value) => {
                    Out.Enqueue((key, $"{id}={value}"));
                    OnOutput?.Invoke(key, $"{id}={value}");
                }, TimeSpan.FromSeconds(10), newer, remember, share, idleKeys);
        }

        public static async Task<Host> OpenAsync(string file, SourceActorVersion a, SourceActorVersion? b = null, SourceActorVersion? newer = null, int shards = 4, TimeSpan? remember = null, AttoDurableShareV1? share = null, int idleKeys = 256)
        {
            var actors = await AttoDurableActorRuntimeV1.StartAsync();
            try { return new(file, actors, shards, b is null ? [a] : [a, b], newer, remember, share, idleKeys); }
            catch { await actors.DisposeAsync(); throw; }
        }

        public IAttoDurableNodeV1 Node(string name, SourceActorVersion code) => _actors.Node(name, code);
        public string[] Of(string key) => Out.Where(one => one.Key == key).Select(one => one.Output).ToArray();

        /// <summary>The messages are m1, m2, ... after <paramref name="before"/>.</summary>
        public async Task TellAsync(string key, int before, params string[] texts)
        {
            for (var i = 0; i < texts.Length; i++) Equal(Durable.Ok, await Table.TellAsync(key, $"m{before + i + 1}", texts[i]), "accepted");
        }

        /// <summary>Returns the last turn that stopped a key.</summary>
        public async Task<AttoDurableTurnV1?> RunAllAsync()
        {
            AttoDurableTurnV1? stopped = null;
            for (var shard = 0; shard < Table.ShardCount; shard++)
                for (AttoDurableTurnV1 turn; (turn = await Table.DispatchNextAsync(shard)).Status != Durable.Idle;) {
                    Require(turn.Status is Durable.Ok or Durable.Stopped, "turn: " + turn);
                    if (turn.Status == Durable.Stopped) stopped = turn;
                }
            return stopped;
        }

        /// <summary>One round of the loop of a host that shares its shards.</summary>
        public async Task<int> ShareAsync()
        {
            var ran = 0;
            foreach (var shard in await Table.ShareAsync())
                for (AttoDurableTurnV1 turn; (turn = await Table.DispatchNextAsync(shard)).Status is not (Durable.Idle or Durable.NotOwner or Durable.Busy); ran++)
                    Equal(Durable.Ok, turn.Status, "turn: " + turn.Failure);
            return ran;
        }

        public async ValueTask DisposeAsync()
        {
            Table.Dispose();
            await _actors.DisposeAsync();
            _store.Dispose();
        }
    }

    private static async Task StateAndUnreadMessagesSurviveARestartAsync()
    {
        var file = NewFile();
        string[] texts = ["a", "ä€😀", "wait", ""];
        await using (var h = await Host.OpenAsync(file, V1)) {
            await h.TellAsync("x", 0, texts[..2]);
            Require(await h.RunAllAsync() is null, "nothing stops");
            await h.TellAsync("x", 2, texts[2..]);
            Equal(Durable.Duplicate, await h.Table.TellAsync("x", "m1", "a"), "a repeat");
            await RefusedAsync<ArgumentException>(async () => await h.Table.TellAsync("x", "m1", "b"), "the same ID with another text");
            await RefusedAsync<ArgumentException>(async () => await h.Table.TellAsync("x", "m9", 5), "an int for an actor of Strings");
            await RefusedAsync<ArgumentException>(async () => await h.Table.TellAsync("x", "m9", "\ud83d"), "half a character");
            Same(Outputs(texts[..2]), h.Of("x"), "before");
        }
        await using (var h = await Host.OpenAsync(file, V1)) {
            h.Table.Resume("x", Resume.Retry);
            await h.RunAllAsync();
            Same(Outputs(texts)[6..], h.Of("x"), "after"); // on_start did not run again
            Equal(new AttoDurableNodeStatsV1(2, 0, 0), h.Table.Stats("a"), "stats");
        }
    }

    private static partial class Sqlite
    {
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_open", StringMarshalling = StringMarshalling.Utf8)]
        internal static partial int Open(string path, out IntPtr database);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_exec", StringMarshalling = StringMarshalling.Utf8)]
        internal static partial int Run(IntPtr database, string sql, IntPtr row, IntPtr context, IntPtr error);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_close")]
        internal static partial int Close(IntPtr database);
    }

    private static async Task SavesThatWaitShareATransactionAsync()
    {
        var file = NewFile();
        using var store = new AttoSqliteActorStoreV1(file);
        string[] keys = [.. Enumerable.Range(0, 20).Select(i => "k" + i)];
        bool Tell(string key, string id, string text) => store.Enqueue(new("t", "d", "a", key), new(id, System.Text.Encoding.UTF8.GetBytes(text)));
        foreach (var key in keys) store.Bootstrap(new("t", "d", "a", key), "s", []);
        Require(Tell("k7", "m0", "a"), "new");
        Equal(0, Sqlite.Open(file, out var other), "open");
        void Sql(string sql) => Equal(0, Sqlite.Run(other, sql, 0, 0, 0), sql);

        // While another process writes, the first save waits for it and the rest wait for the first.
        async Task<Task<bool>[]> TogetherAsync(Func<string, string> id)
        {
            Sql("BEGIN IMMEDIATE");
            var (told, threads) = (new List<Task<bool>>(), new List<Thread>());
            foreach (var key in keys) {
                var one = new TaskCompletionSource<bool>();
                var thread = new Thread(() => { try { one.SetResult(Tell(key, id(key), "b")); } catch (Exception failure) { one.SetException(failure); } });
                thread.Start();
                told.Add(one.Task);
                threads.Add(thread);
                if (told.Count == 1) await Task.Delay(200);
            }
            foreach (var thread in threads.Skip(1)) while ((thread.ThreadState & System.Threading.ThreadState.WaitSleepJoin) == 0) await Task.Delay(1);
            Sql("COMMIT");
            return [.. told];
        }
        try {
            var told = await TogetherAsync(key => key == "k7" ? "m0" : "m1");
            await RefusedAsync<ArgumentException>(() => told[7], "the same ID with other contents");
            for (var i = 0; i < 20; i++) if (i != 7) Require(await told[i], "k" + i);
            for (var i = 0; i < 20; i++) Require(!(i == 7 ? Tell("k7", "m0", "a") : Tell("k" + i, "m1", "b")), "saved: k" + i);

            // A failure that ends the transaction fails all that are in it, and none of them is saved.
            Sql("CREATE TRIGGER ends BEFORE INSERT ON durable_inbox WHEN NEW.node='k9' BEGIN SELECT RAISE(ROLLBACK,'disk full'); END");
            var lost = await TogetherAsync(_ => "m2");
            Require(await lost[0], "it was alone");
            foreach (var one in lost[1..]) {
                var failure = await RefusedAsync<InvalidOperationException>(() => one, "it was not saved");
                Require(failure.Message.Contains("disk full"), failure.Message);
            }
            Sql("DROP TRIGGER ends");
            Require(!Tell("k0", "m2", "b"), "the first is saved");
            foreach (var key in keys[1..]) Require(Tell(key, "m2", "b"), "the others are not: " + key);
        }
        finally { Sqlite.Close(other); }
    }

    private static async Task KeysThatWereIdleForLongestAreDroppedAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, shards: 1, idleKeys: 2);
        string[] keys = ["a", "b", "c", "d", "e", "f"], texts = ["one", "two", "three"];
        string[] InMemory() => [.. keys.Where(key => h.Table.KeyStatus(key).State == Key.Active)];
        for (var round = 0; round < 3; round++)
            foreach (var key in keys) {
                await h.TellAsync(key, round, texts[round]);
                Require(await h.RunAllAsync() is null, "nothing stops");
            }
        Same(["e", "f"], InMemory(), "the last two");
        foreach (var key in keys) Same(Outputs(texts), h.Of(key), key);
        foreach (var key in (string[])["e", "a"]) {
            await h.TellAsync(key, 3, "four");
            Require(await h.RunAllAsync() is null, "nothing stops");
        }
        Same(["a", "e"], InMemory(), "f was idle for longest");
        Same(Outputs([.. texts, "four"]), h.Of("a"), "a goes on");
        Same(Outputs([.. texts, "four"]), h.Of("e"), "and e");
    }

    private static async Task OldReceiptsAreRemovedAsync()
    {
        var file = NewFile();
        string[] texts = [.. Enumerable.Range(0, 300).Select(i => $"{i}")];
        await using (var h = await Host.OpenAsync(file, V1)) { // for 7 days
            await h.TellAsync("x", 0, texts);
            await h.TellAsync("y", 0, "a");
            Require(await h.RunAllAsync() is null, "no key stops");
            Equal(Durable.Duplicate, await h.Table.TellAsync("x", "m1", "0"), "a repeat");
            h.OnOutput = (_, _) => throw new IOException("nobody takes it");
            await h.TellAsync("y", 1, "b");
            Require(await h.RunAllAsync() is not null, "y stops with its outputs");
        }
        await using var table = await Host.OpenAsync(file, V1, remember: TimeSpan.FromMilliseconds(1));
        for (var i = 0; i < 6; i++) {
            await Task.Delay(5);
            Require(await table.RunAllAsync() is null, "no work");
        }
        Equal(Durable.Duplicate, await table.Table.TellAsync("y", "m2", "b"), "its outputs wait");
        Require(await table.RunAllAsync() is null, "they are delivered");
        for (var i = 0; i < 6; i++) {
            await Task.Delay(5);
            Require(await table.RunAllAsync() is null, "no work");
        }
        Equal(Durable.Ok, await table.Table.TellAsync("y", "m2", "b"), "this id is new again");
        foreach (var n in (int[])[1, 256, 257, 300]) Equal(Durable.Ok, await table.Table.TellAsync("x", $"m{n}", "again"), "this one, too");
        Require(await table.RunAllAsync() is null, "they run again");
    }

    private static async Task ProcessesShareTheShardsAsync()
    {
        var file = NewFile();
        var lease = TimeSpan.FromMilliseconds(600);
        string[] keys = [.. Enumerable.Range(0, 24).Select(i => "k" + i)];
        var a = await Host.OpenAsync(file, V1, shards: 9, share: new("a", lease));
        await using var b = await Host.OpenAsync(file, V1, shards: 9, share: new("b", lease));
        Equal(Durable.NotOwner, (await a.Table.DispatchNextAsync(0)).Status, "before it has shards");
        Equal(9, (await a.Table.ShareAsync()).Count, "alone");
        Equal(0, (await b.Table.ShareAsync()).Count, "a has all");
        // b accepts messages for shards of a, between those that a accepts.
        foreach (var key in keys) { await a.TellAsync(key, 0, "a"); await b.TellAsync(key, 1, "b"); await a.TellAsync(key, 2, "c"); }
        while (a.Out.Count < keys.Length * 9) await a.ShareAsync();
        foreach (var key in keys) Same(Outputs("a", "b", "c"), a.Of(key), key);

        async Task Until(Func<bool> done, string what, params Host[] hosts)
        {
            for (var clock = Stopwatch.StartNew(); !done(); await Task.Delay(1)) {
                Require(clock.ElapsedMilliseconds < 20_000, what);
                foreach (var host in hosts) await host.ShareAsync();
            }
        }
        int Shards(Host h) => Enumerable.Range(0, 9).Count(shard => h.Table.Runs(shard));
        await Until(() => Shards(a) == 5 && Shards(b) == 4 || Shards(a) == 4 && Shards(b) == 5, "both have a part", a, b);
        await using (var other = await Host.OpenAsync(file, V1, shards: 8, share: new("c", lease)))
            await RefusedAsync<InvalidOperationException>(async () => await other.Table.ShareAsync(), "another number of shards");

        // a stands still after one more message, and its lease ends. b runs the rest, also for a's shards.
        var slow = keys.First(key => a.Table.Runs(a.Table.ShardOf(key)));
        await a.TellAsync(slow, 3, "wait");
        var running = a.Table.DispatchNextAsync(a.Table.ShardOf(slow)).AsTask();
        foreach (var key in keys) if (key != slow) await b.TellAsync(key, 3, "wait");
        await Until(() => keys.All(key => b.Of(key).Concat(a.Of(key)).Contains(Outputs("a", "b", "c", "wait")[^1])), "b runs all", b);
        Equal((9, 0), (Shards(b), Shards(a)), "b has all");
        Require((await running).Status is Durable.Ok or Durable.NotOwner, "a");
        foreach (var key in keys) Same(Outputs("a", "b", "c", "wait")[9..], a.Of(key)[9..].Concat(b.Of(key)).Distinct(), key);

        // It comes back, and ends.
        await Until(() => Shards(a) >= 4, "a is back", a, b);
        foreach (var key in keys) await a.TellAsync(key, 4, "e");
        await a.DisposeAsync();
        await Until(() => keys.All(key => b.Of(key).Contains(Outputs("a", "b", "c", "wait", "e")[^3])), "b runs the rest", b);
        Equal(9, Shards(b), "b has all again");

        // The next one does not wait for the lease of one that ended, which is longer than this test may take.
        file = NewFile();
        await using (var first = await Host.OpenAsync(file, V1, shards: 9, share: new("first", TimeSpan.FromMinutes(5))))
            Equal(9, (await first.Table.ShareAsync()).Count, "the first has all");
        await using var second = await Host.OpenAsync(file, V1, shards: 9, share: new("second"));
        Equal(9, (await second.Table.ShareAsync()).Count, "the second has all");
    }

    /// <summary>
    /// Several processes tell and run messages on one file. They are killed, or stand still until
    /// the others have taken their shards and then go on.
    /// </summary>
    private static async Task KilledAndFrozenProcessesShareTheShardsAsync(int kills, int seed, params string[] also)
    {
        var (random, file) = (new Random(seed), NewFile());
        var (tried, accepted) = (new ConcurrentBag<string>(), new ConcurrentBag<string>());
        var children = new List<Process>();
        var (started, working) = (0, new ConcurrentDictionary<int, bool>());
        void Start() {
            var other = also.Length != 0 && started % 2 == 1;
            var start = new ProcessStartInfo(other ? also[0] : Environment.ProcessPath!) { RedirectStandardOutput = true };
            if (!other && Path.GetFileNameWithoutExtension(Environment.ProcessPath) == "dotnet") start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "Ores.Net.DurableGeneralActors.dll"));
            foreach (var argument in (string[])[.. other ? also[1..] : ["--share"], "p" + started++, file]) start.ArgumentList.Add(argument);
            var child = Process.Start(start)!;
            child.OutputDataReceived += (_, line) => {
                if (line.Data is not { Length: > 1 } said) return;
                if (said[0] == '!') working[child.Id] = true;
                (said[0] == '?' ? tried : accepted).Add(said[1..]);
            };
            child.BeginOutputReadLine();
            children.Add(child);
        }
        // In one command: on macOS, .NET does not see that a child has ended while another one stands still.
        void Freeze(Process child) { using var shell = Process.Start("sh", ["-c", "kill -STOP $0; sleep 1.5; kill -CONT $0", child.Id.ToString()]); shell.WaitForExit(); }
        var frozen = 0;
        try {
            for (var i = 0; i < 3; i++) Start();
            for (var i = 0; i < kills; i++) {
                var before = accepted.Count;
                for (var clock = Stopwatch.StartNew(); accepted.Count < before + 40 || !children.All(child => working.ContainsKey(child.Id)); await Task.Delay(5)) {
                    Require(children.All(child => !child.HasExited), "no process fails");
                    Require(clock.ElapsedMilliseconds < 60_000, "messages are accepted");
                }
                await Task.Delay(random.Next(0, 300));
                var child = children[random.Next(children.Count)];
                if (random.Next(2) == 0) {
                    Freeze(child); // for three leases
                    frozen++;
                    continue;
                }
                child.Kill();
                child.WaitForExit(); // with all it has said
                children.Remove(child);
                Start();
            }
        }
        finally { foreach (var child in children) { child.Kill(); child.WaitForExit(); } }

        await using var h = await Host.OpenAsync(file, V1, shards: 8, share: new("last"));
        string[] keys = [.. Enumerable.Range(0, 5).Select(i => "k" + i)];
        foreach (var key in keys) await h.Table.TellAsync(key, "end", "end");
        for (var clock = Stopwatch.StartNew(); h.Out.Count(one => one.Output.StartsWith("end/0=")) < keys.Length; await h.ShareAsync())
            Require(clock.ElapsedMilliseconds < 60_000, "the rest runs");
        foreach (var key in keys) {
            var ran = h.Of(key).Single(output => output.StartsWith("end/0="))["end/0=start,".Length..].Split(',', StringSplitOptions.RemoveEmptyEntries)[..^1];
            Equal(ran.Length, ran.Distinct().Count(), key + ": no message runs twice");
            Same([], accepted.Where(line => line.StartsWith(key + " ")).Select(line => line[3..]).Except(ran), key + ": every accepted message ran, seed " + seed);
            Same([], ran.Except(tried.Where(line => line.StartsWith(key + " ")).Select(line => line[3..])), key + ": nothing else ran");
            foreach (var sender in ran.GroupBy(text => text.Split('.')[0]))
                Same(sender.OrderBy(text => int.Parse(text.Split('.')[1])), sender, key + ": in order");
        }
        Console.WriteLine($"shared shards: {kills - frozen} kills, {frozen} times frozen, {accepted.Count} messages: "
            + string.Join(" ", accepted.GroupBy(line => line[3..].Split('.')[0]).OrderBy(group => group.Key.Length).ThenBy(group => group.Key).Select(group => $"{group.Key}={group.Count()}")));
    }

    /// <summary>The same with processes of another backend between ours.</summary>
    internal static async Task ShareWithAsync(int kills, string[] also)
    {
        _folder = Directory.CreateTempSubdirectory("atto-durable-").FullName;
        try { await KilledAndFrozenProcessesShareTheShardsAsync(kills, Environment.TickCount, also); }
        finally { Directory.Delete(_folder, recursive: true); }
    }

    /// <summary>One of several processes. It tells messages and runs those of its shards until it is killed.</summary>
    internal static async Task ShareShardsAsync(string name, string file)
    {
        using var says = TextWriter.Synchronized(new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true });
        await using var h = await Host.OpenAsync(file, V1, shards: 8, share: new(name, TimeSpan.FromMilliseconds(500)));
        for (var n = 0;; n += 5) {
            await Task.WhenAll(Enumerable.Range(n, 5).Select(one => Task.Run(() => TellAsync(one)))); // they may share a save
            await h.ShareAsync();
        }

        async Task TellAsync(int n)
        {
            var (key, text) = ($"k{n % 5}", $"{name}.{n}");
            says.Write($"?{key} {text}\n");
            Require(await h.Table.TellAsync(key, text, text) is Durable.Ok, "accepted");
            says.Write($"!{key} {text}\n");
        }
    }

    private static async Task AFailureStopsOnlyItsKeyAndNothingOfItLeavesAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, shards: 1);
        await h.TellAsync("x", 0, "a", "panic", "b");
        await h.TellAsync("y", 0, "a");
        var stopped = await h.RunAllAsync();
        Require(stopped is { Key: "x" } && stopped.Failure!.ToString().Contains("asked to fail"), "stopped: " + stopped);
        Same(Outputs("a"), h.Of("x"), "the failed message had sent something");
        Same(Outputs("a"), h.Of("y"), "the other key");
        h.Table.Resume("x", Resume.Retry);
        Equal("x", (await h.RunAllAsync())?.Key, "it fails again");
        h.Table.Resume("x", Resume.Discard);
        await h.RunAllAsync();
        Same([.. Outputs("a"), "m3/0=start,a,b,", "m3/1=2", "m3/2=False"], h.Of("x"), "without the message");
    }

    private static async Task ATakeoverDoesNotWaitForAReceiveThatWaitsAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, V1, shards: 1);
        await h.TellAsync("x", 0, "a", "long");
        await h.Table.DispatchNextAsync(0);
        var turn = h.Table.DispatchNextAsync(0).AsTask(); // sleeps for a minute
        await Task.Delay(100);
        Require(!turn.IsCompleted, "it waits");
        Equal(Durable.Busy, (await h.Table.DispatchNextAsync(0)).Status, "the shard is busy");
        Equal(Durable.Busy, (await h.Table.MoveAsync(0, "b", 1, TimeSpan.FromMilliseconds(20))).Status, "a move waits for the message");
        Equal(new AttoDurableMoveV1(Durable.Ok, 2), h.Table.TakeOver(0, "b", 1), "a takeover does not");
        Equal(Durable.StaleEpoch, (await turn.WaitAsync(TimeSpan.FromSeconds(10))).Status, "the old turn ends");
        Same(Outputs("a"), h.Of("x"), "the unfinished message sent nothing");
        h.Table.Resume("x", Resume.Discard); // not stopped, so this drops nothing
        turn = h.Table.DispatchNextAsync(0).AsTask();
        await Task.Delay(100);
        Require(!turn.IsCompleted, "the message runs again on the new owner");
        h.Table.Dispose(); // also does not wait
        Equal(Durable.Closed, (await turn.WaitAsync(TimeSpan.FromSeconds(10))).Status, "closed");
    }

    private static async Task AWaitingReceiveHoldsNoThreadAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, shards: 64);
        for (var k = 0; k < 400; k++) await h.TellAsync("k" + k, 0, "long");
        // Each call returns to this thread although its receive sleeps for a minute.
        var turns = Enumerable.Range(0, 64).Select(shard => h.Table.DispatchNextAsync(shard).AsTask()).ToArray();
        await Task.Delay(300);
        Equal(64, turns.Count(turn => !turn.IsCompleted), "shards that wait at once");
        h.Table.Dispose();
        foreach (var turn in turns) Equal(Durable.Closed, (await turn.WaitAsync(TimeSpan.FromSeconds(10))).Status, "closed");
        Refused<InvalidOperationException>(() => h.Table.Tell("x", "m1"), "a call that could not wait");
        Refused<InvalidOperationException>(() => h.Table.DispatchNext(0), "a call that could not wait");
    }

    private static async Task OnStartRunsOnceForSeveralFirstMessagesAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, V2, shards: 1);
        for (var round = 0; round < 20; round++) {
            var key = "x" + round;
            var (_, owner, epoch, _) = h.Table.Placement(0);
            var told = Enumerable.Range(0, 8).Select(n => h.Table.TellAsync(key, "m" + n, "t").AsTask()).ToArray();
            h.Table.TakeOver(0, owner == "a" ? "b" : "a", epoch); // the state may be from the earlier owner
            foreach (var one in told) Equal(Durable.Ok, await one, "accepted");
            Require(await h.RunAllAsync() is null, "nothing stops");
            Require(h.Of(key)[^3].EndsWith("=start,t,t,t,t,t,t,t,t,"), "one start: " + h.Of(key)[^3]);
        }
    }

    private static async Task ABlockConvertsSavedStateAndAnotherGoesBackAsync()
    {
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, V1)) { await h.TellAsync("x", 0, "a", "b"); await h.TellAsync("y", 0, "a"); await h.RunAllAsync(); }
        await using (var h = await Host.OpenAsync(file, V2)) {
            await h.TellAsync("x", 2, "c");
            await h.RunAllAsync();
            Same(Outputs("a", "b", "c")[6..], h.Of("x"), "converted");
            Equal(1L, h.Table.Stats("a").Converted, "converted");
            Equal(1, (await h.Table.ConvertIdleAsync(null, 10)).Converted, "y has no message and is converted too");
        }
        await using (var h = await Host.OpenAsync(file, V1)) {
            await h.TellAsync("x", 3, "d");
            Require((await h.RunAllAsync())?.Failure?.Message.Contains("E_UPGRADE_MIGRATE_MISSING: actor Ledger: field 'history'") == true, "the old version cannot read it alone");
        }
        await using (var h = await Host.OpenAsync(file, V1, newer: V2)) {
            h.Table.Resume("x", Resume.Retry);
            await h.TellAsync("y", 1, "b");
            Require(await h.RunAllAsync() is null, "with the newer version's block it can");
            Same(Outputs("a", "b", "c", "d")[9..], h.Of("x"), "x went back");
            Same(Outputs("a", "b")[3..], h.Of("y"), "y went back");
        }
    }

    private static async Task AFailedBlockStopsTheKeyAndChangesNothingAsync()
    {
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, V1)) { await h.TellAsync("x", 0, "a", "b", "c"); await h.TellAsync("y", 0, "a"); await h.RunAllAsync(); }
        await using (var h = await Host.OpenAsync(file, Fails)) { // its block divides by count - 3
            await h.TellAsync("x", 3, "d");
            await h.TellAsync("y", 1, "b");
            Equal("x", (await h.RunAllAsync())?.Key, "stopped");
            Equal(Key.Stopped, h.Table.KeyStatus("x").State, "status");
            Equal(1L, h.Table.Stats("a").Converted, "y goes on");
        }
        await using (var h = await Host.OpenAsync(file, V1)) {
            h.Table.Resume("x", Resume.Retry);
            await h.RunAllAsync();
            Same(Outputs("a", "b", "c", "d")[9..], h.Of("x"), "the old version still can");
        }
    }

    private static async Task TwoVersionsRunSideBySideAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, V2, shards: 1);
        await h.TellAsync("x", 0, "a"); await h.RunAllAsync();
        Equal(Durable.Ok, (await h.Table.MoveAsync(0, "b", 1)).Status, "to the new version");
        await h.TellAsync("x", 1, "b"); await h.RunAllAsync();
        Equal(Durable.Busy, h.Table.RemoveNode("b").Status, "it owns the shard");
        Equal(Durable.Ok, (await h.Table.MoveAsync(0, "a", 2)).Status, "and back");
        var kept = h.Table.RemoveNode("b");
        Equal((Durable.Busy, 1L), (kept.Status, kept.Unconverted), "its block is still needed");
        Equal(1, (await h.Table.ConvertIdleAsync(null, 10)).Converted, "converted back");
        Equal(Durable.Ok, h.Table.RemoveNode("b").Status, "no longer needed");
        await h.TellAsync("x", 2, "c"); await h.RunAllAsync();
        Same(Outputs("a", "b", "c"), h.Of("x"), "nothing lost");
        h.Table.AddNode(h.Node("c", V2));
        Require(Refused<ArgumentException>(() => h.Table.AddNode(h.Node("d", OneWay)), "no way back").Message.Contains("E_UPGRADE_MIGRATE_MISSING"), "the reason");
        Require(Refused<ArgumentException>(() => h.Table.AddNode(h.Node("d", Numbers)), "other messages").Message.Contains("receives other messages"), "the reason");
    }

    /// <summary>The next process starts with the stable version, and has the candidate only later.</summary>
    private static async Task ATrialThatWasCutShortStopsOnlyWhatItSavedAsync()
    {
        var file = NewFile();
        string[] keys = [.. Enumerable.Range(0, 12).Select(i => "k" + i)], saved;
        await using (var h = await Host.OpenAsync(file, V1, V2)) {
            foreach (var key in keys) await h.TellAsync(key, 0, "a");
            Require(await h.RunAllAsync() is null, "nothing stops");
            for (var shard = 0; shard < 2; shard++) Equal(Durable.Ok, (await h.Table.MoveAsync(shard, "b", 1)).Status, "the candidate gets it");
            foreach (var key in keys) await h.TellAsync(key, 1, "b");
            Require(await h.RunAllAsync() is null, "nothing stops");
            saved = [.. keys.Where(key => h.Table.ShardOf(key) < 2).Order(StringComparer.Ordinal)];
            Require(saved.Length > 0 && saved.Length < keys.Length, "keys on both");
        }
        await using (var h = await Host.OpenAsync(file, V1)) {
            foreach (var key in keys) await h.TellAsync(key, 2, "c");
            await h.RunAllAsync();
            var report = h.Table.Report(99);
            Same(saved, report.StoppedKeys.Select(one => one.Key).Order(StringComparer.Ordinal), "only these stop");
            Equal((long)saved.Length, report.WaitingMessages, "their messages wait");
            foreach (var key in keys.Except(saved)) Same(Outputs("a", "b", "c").Skip(6), h.Of(key), key);
        }
        await using (var h = await Host.OpenAsync(file, V1, newer: V2)) {
            foreach (var key in saved) h.Table.Resume(key, Resume.Retry);
            Require(await h.RunAllAsync() is null, "with that version they go on");
            foreach (var key in saved) Same(Outputs("a", "b", "c").Skip(6), h.Of(key), key);
        }
    }

    /// <summary>The text is the same as Java's.</summary>
    private static async Task TheReportIsOpenMetricsAsync()
    {
        using var expected = new StreamReader(typeof(Checks).Assembly.GetManifestResourceStream("report.txt")!);
        var report = new AttoDurableReportV1("Order", 8, 3, 2, [new("private", 1, "v1", "why")],
            new Dictionary<string, AttoDurableNodeStatsV1> { ["v2"] = new(7, 1, 5), ["v\"1\\"] = new(40, 1, 0) }, 6, 1,
            new(1, 1_500_000_002, [0, 2, 3, 3, 3, 4, 4, 4]), "disk full");
        Equal(await expected.ReadToEndAsync(), report.OpenMetrics(), "the text");
    }

    private static async Task OneKeyReceivesEveryTypeAsync()
    {
        var file = NewFile();
        object[] mail = [7L, true, "x", false, long.MinValue, ""];
        await using (var h = await Host.OpenAsync(file, Mixed)) {
            for (var i = 0; i < mail.Length; i++) Equal(Durable.Ok, await h.Table.TellAsync("x", "m" + (i + 1), mail[i]), "accepted");
            Require((await RefusedAsync<ArgumentException>(async () => await h.Table.TellAsync("x", "m7", 1.5), "double")).Message.Contains("does not receive double"), "the reason");
        }
        await using var after = await Host.OpenAsync(file, Mixed);
        after.Table.Resume("x", Resume.Retry);
        Require(await after.RunAllAsync() is null, "nothing stops");
        Same(Outputs("7", "true", "x", "false", long.MinValue.ToString(), ""), after.Of("x"), "in order, with their types");
    }

    private static async Task AVersionIsCheckedBeforeItRunsAsync()
    {
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, V1)) { await h.TellAsync("x", 0, "a"); await h.RunAllAsync(); await h.TellAsync("x", 1, "b"); }
        using var store = new AttoSqliteActorStoreV1(file);
        AttoDurableUpgradeCheckV1 Check(SourceActorVersion version, SourceActorVersion? newer = null) =>
            AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Ledger", version, newer);
        Require(Check(V1).Ok && Check(V2).Ok && Check(OneWay).Ok, "these can continue");
        Equal("atto.actor.state.v1|Ledger|0:log:String:mut|1:count:int:mut|2:odd:bool:mut|", Check(V2).States.Single().Descriptor, "descriptor");
        var waiting = Check(Numbers).Messages.Single();
        Equal(new AttoDurableWaitingTypeV1("String", 1, "this version does not receive String"), waiting, "a waiting text");
        Require(Refused<ArgumentException>(() => AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Other", V1), "another type").Message
            .Contains("not for actor type Other"), "the reason");
    }

    private static async Task CodeThatCannotBeSavedIsRefusedAsync()
    {
        foreach (var (code, why) in new[] { (WithInit, "init has parameters") })
            Require((await RefusedAsync(code)).Contains(why), why);
        await using var h = await Host.OpenAsync(NewFile(), StartFails);
        var failed = await RefusedAsync<Exception>(async () => await h.Table.TellAsync("x", "m1", "a"), "on_start fails");
        Require(failed.Message.Contains("failed to start"), failed.ToString());
        Equal(Key.Idle, h.Table.KeyStatus("x").State, "nothing was stored");

        static async Task<string> RefusedAsync(SourceActorVersion code)
        {
            try { await using var h = await Host.OpenAsync(NewFile(), code); }
            catch (ArgumentException refused) { return refused.Message; }
            return "";
        }
    }

    /// <summary>
    /// What Java's AttoDurableKeyedActorsV1 stored for the same ledger.atto after the messages "a" and "ä€😀". The same messages
    /// must store the same here, and this table must continue from Java's bytes.
    /// </summary>
    private static async Task SavedStateIsTheSameAsJavasAsync()
    {
        const string schema = "state:f444e88e2b382206d60b8078b2928e216f76a77caa87b3b33b15721a2796ea7e";
        var state = Convert.FromHexString("4154544F415330310000000300036C6F67030000001273746172742C612CC3A4E282ACF09F98802C0005636F756E7401000000000000000200036F64640200");
        var message = Convert.FromHexString("53C3A4E282ACF09F9880");
        AttoDurableAddressV1 At(string key) => new("tenant", "test", "Ledger", key);
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, V1)) { await h.TellAsync("k", 0, "a", "ä€😀"); await h.RunAllAsync(); await h.TellAsync("k", 2, "ä€😀"); }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            var saved = store.Activate(At("k"));
            Equal((schema, 2L), (saved.Snapshot.Schema, saved.Snapshot.Version), "schema and version");
            Equal(Convert.ToHexString(state), Convert.ToHexString(saved.Snapshot.State), "state");
            Equal(Convert.ToHexString(message), Convert.ToHexString(saved.Inbox.Single().Payload), "message");
            store.Bootstrap(At("j"), schema, state);
            store.Enqueue(At("j"), new("m3", message));
        }
        await using (var h = await Host.OpenAsync(file, V1)) {
            h.Table.Resume("j", Resume.Retry);
            await h.RunAllAsync();
            Same(Outputs("a", "ä€😀", "ä€😀")[6..], h.Of("j"), "continued");
        }
    }

    /// <summary>The same for the enums of gauge.atto. Java's AttoDurableGeneralActorsGuestTest stores these for the same messages.</summary>
    private static async Task EnumsAreTheSameAsJavasAsync()
    {
        const string schema = "state:f5afa2eb362b005f6a529f2ff4c7314414f2ebb190ce4c51de08ac5a9359f884";
        const string descriptor = "atto.actor.state.v1|Gauge|0:unit:Unit#7aedffe574b6d1560accc79212ce685f:mut|1:level:Level#0e08c845c9ce0f634afa9cd85473e46d:mut|";
        string[] states = ["4154544F41533031000000020004756E6974040004466F6F7400056C6576656C04000448696768010000000000000002040004466F6F74",
            "4154544F41533031000000020004756E6974040004466F6F7400056C6576656C0400054E616D656402010300000009C3A4E282ACF09F9880"];
        AttoDurableAddressV1 At(string key) => new("tenant", "test", "Gauge", key);
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, Gauge)) {
            await h.TellAsync("k1", 0, "up", "up");
            await h.TellAsync("k2", 0, "up", "ä€😀");
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m1/0=0", "m1/1=high", "m2/0=1", "m2/1=high"], h.Of("k1"), "k1");
            Same(["m1/0=0", "m1/1=high", "m2/0=1", "m2/1=ä€😀"], h.Of("k2"), "k2");
        }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            Equal(descriptor, store.StateDescription(schema), "descriptor");
            for (var k = 0; k < 2; k++) {
                var saved = store.Activate(At("k" + (k + 1))).Snapshot;
                Equal(schema, saved.Schema, "schema");
                Equal(states[k], Convert.ToHexString(saved.State), "state");
                store.Bootstrap(At("j" + (k + 1)), schema, Convert.FromHexString(states[k]));
                store.Enqueue(At("j" + (k + 1)), new("m3", "Sup"u8.ToArray()));
            }
        }
        await using (var h = await Host.OpenAsync(file, Gauge)) {
            foreach (var key in new[] { "j1", "j2" }) h.Table.Resume(key, Resume.Retry);
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m3/0=2", "m3/1=high"], h.Of("j1"), "continued");
            Same(["m3/0=100", "m3/1=high"], h.Of("j2"), "continued");
        }
    }

    private static async Task EnumsAreConvertedAsync()
    {
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, Gauge)) {
            await h.TellAsync("high", 0, "up", "up");
            await h.TellAsync("text", 0, "é");
            await h.RunAllAsync();
        }
        AttoDurableUpgradeCheckV1 Check(SourceActorVersion version, SourceActorVersion? newer = null)
        {
            using var store = new AttoSqliteActorStoreV1(file);
            return AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Gauge", version, newer);
        }
        Require(Check(Gauge).Ok && Check(GaugeMore).Ok && Check(GaugeTone).Ok, "these can continue");
        Require(Check(GaugeChanged).States.Single().Problem!.Contains("field 'level' changed its type"), "an enum with one more case");
        await using (var h = await Host.OpenAsync(file, GaugeChanged)) {
            await h.TellAsync("high", 2, "a");
            Require((await h.RunAllAsync())?.Failure?.Message.Contains("field 'level' changed its type") == true, "such a key stops");
        }
        await using (var h = await Host.OpenAsync(file, Gauge, GaugeTone, shards: 1)) {
            await h.Table.MoveAsync(0, "b", 1);
            h.Table.Resume("high", Resume.Retry);
            await h.TellAsync("text", 1, "up");
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m3/0=12", "m3/1=a"], h.Of("high"), "converted by the block");
            Same(["m2/0=100", "m2/1=high"], h.Of("text"), "converted by the block");
        }
        Require(!Check(Gauge).Ok && Check(Gauge, GaugeTone).Ok, "only the newer version has the way back");
        await using (var h = await Host.OpenAsync(file, Gauge, newer: GaugeTone)) {
            await h.TellAsync("high", 3, "up");
            await h.TellAsync("text", 2, "up");
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m4/0=100", "m4/1=high"], h.Of("high"), "converted back");
            Same(["m3/0=91", "m3/1=high"], h.Of("text"), "converted back"); // 101 - 10
        }
        await using (var h = await Host.OpenAsync(file, GaugeMore)) {
            await h.TellAsync("high", 4, "up");
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m5/0=101", "m5/1=high"], h.Of("high"), "carried next to a new field");
        }
    }

    private static async Task ADurableActorRunsOnlyWhereItIsStoredAsync()
    {
        // The word adds no state, so an actor may gain or lose it between versions.
        string[] texts = ["a", "b", "c", "d"], outputs = Outputs(texts);
        SourceActorVersion[] versions = [Declared, V1, DeclaredSerial, Declared];
        var file = NewFile();
        for (int i = 0; i < texts.Length; i++) {
            await using var h = await Host.OpenAsync(file, versions[i]);
            await h.TellAsync("k", i, texts[i]);
            await h.RunAllAsync();
            Same(outputs[(3 * i)..(3 * i + 3)], h.Of("k"), "message " + i);
        }
        // A state block without fields. The messages are stored all the same.
        file = NewFile();
        await using (var h = await Host.OpenAsync(file, Echo)) { await h.TellAsync("k", 0, "a"); await h.RunAllAsync(); await h.TellAsync("k", 1, "b"); }
        using (var store = new AttoSqliteActorStoreV1(file))
            Equal("4154544F4153303100000000", Convert.ToHexString(store.Activate(new("tenant", "test", "Echo", "k")).Snapshot.State), "empty state");
        await using (var h = await Host.OpenAsync(file, Echo)) {
            h.Table.Resume("k", Resume.Retry);
            await h.RunAllAsync();
            Same(["m2/0=b"], h.Of("k"), "after a restart");
        }

        var host = new SourceActorOperator();
        SourceMailActorRef Spawn(SourceActorVersion version) => SourceHttpEnvironment.SpawnMailActor(version.Kind, version.Name, version.Serial, version.Create!(""), version: version);
        Equal(0L, await host.RunAsync(() => SourceHttpEnvironment.RunActorProgramAsync(async () => {
            Require(Refused<InvalidOperationException>(() => Spawn(Declared), "a durable actor in memory").Message.StartsWith("E_PERSISTENCE_IO: actor Ledger is durable"), "why it cannot run");
            var live = await SourceHttpEnvironment.ReadyAsync(Spawn(V1));
            var status = host.Actors().Single();
            var result = await host.UpgradeAsync(status.Id, Declared, status.Generation, TimeSpan.FromSeconds(10));
            Equal(SourceActorUpgradeOutcome.Refused, result.Outcome, "upgrade in memory");
            Require(result.Reasons[0].StartsWith("E_PERSISTENCE_IO: actor Ledger: the new version is durable"), "why it cannot be upgraded");
            live.Stop();
            return 0;
        })), "program");
    }

    private static async Task ArraysAreSavedAndCarriedAsync()
    {
        const string descriptor = "atto.actor.state.v1|Shelf|0:sizes:Array<int>:mut|1:flags:Array<bool>:mut|"
            + "2:units:Array<Unit#7aedffe574b6d1560accc79212ce685f>:mut|3:rows:InvertedArray<Row#32541f2c9d2f33837b5b1975ccd94a50>:mut|";
        const string state = "4154544F4153303100000004000573697A65730601000000020000000000000000000000000000000A0005666C61677306020000000200010005756E"
            + "697473060400000002000200054D657465720004466F6F74000000010004726F777307000300046576656E0200000002000100016E01000000020000"
            + "00000000000AFFFFFFFFFFFFFFFF0004756E69740400000002000200054D657465720004466F6F7400010001";
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, Shelf)) {
            await h.TellAsync("x", 0, "a", "yes");
            await h.TellAsync("full", 0, "a", "many");
            var stopped = await h.RunAllAsync();
            Require(stopped is { Key: "full" } && stopped.Failure!.Message.Contains("larger than 1 MiB"), "too large: " + stopped);
            Same(["m1/0=0 false meter 5-f ", "m2/0=0 10 false true meter foot 10-f -1+f "], h.Of("x"), "first");
        }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            var saved = store.Activate(new("tenant", "test", "Shelf", "x")).Snapshot;
            Equal(descriptor, store.StateDescription(saved.Schema), "descriptor");
            Equal(state, Convert.ToHexString(saved.State), "state");
            AttoDurableUpgradeCheckV1 Check(SourceActorVersion version) => AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Shelf", version);
            Require(Check(Shelf).Ok && Check(ShelfMore).Ok, "these can continue");
            Require(Check(ShelfRow).States.Single().Problem!.Contains("field 'rows' changed its type"), "another field in a row");
            Require(Check(ShelfUnit).States.Single().Problem!.Contains("field 'units' changed its type"), "an enum with one more case");
        }
        await using (var h = await Host.OpenAsync(file, ShelfMore)) {
            await h.TellAsync("x", 2, "b");
            await h.TellAsync("full", 2, "b");
            Equal("full", (await h.RunAllAsync())?.Key, "it is too large again");
            h.Table.Resume("full", Resume.Discard);
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m3/0=0 10 20 false true false meter foot meter 15-f -1+f -2-f "], h.Of("x"), "carried");
            Same(["m3/0=0 10 false false meter meter 10-f -1-f "], h.Of("full"), "without the message that was too large");
        }
    }

    private static async Task TextAndDoublesAreSavedAndCarriedAsync()
    {
        // Computed from the format by a separate script, not by this runtime. Other backends read the same file.
        using var hex = new StreamReader(typeof(Checks).Assembly.GetManifestResourceStream("notes-state-v1.hex")!);
        string state = hex.ReadToEnd().Trim();
        var file = NewFile();
        await using (var h = await Host.OpenAsync(file, Notes)) {
            await h.TellAsync("x", 0, "牛乳", "nan", "c");
            await h.TellAsync("full", 0, "a", "many");
            await h.TellAsync("bits", 0, "é");
            var stopped = await h.RunAllAsync();
            Require(stopped is { Key: "full" } && stopped.Failure!.Message.Contains("larger than 1 MiB"), "too large: " + stopped);
            Same(["m1/0=0.1 0.05,牛乳, 0.1 牛乳!?1.0+", "m2/0=0.2 0.1,牛乳,,nan, 0.1 NaN 0.2 牛乳!??1.0- nan!2.0-",
                "m3/0=0.30000000000000004 0.15000000000000002,牛乳,,nan,,c, 0.1 NaN 0.2 0.30000000000000004 牛乳!???1.0+ c!3.0000000000000004-"], h.Of("x"), "first");
        }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            var saved = store.Activate(new("tenant", "test", "Notes", "bits")).Snapshot;
            Equal(state, Convert.ToHexString(saved.State), "state");
            AttoDurableUpgradeCheckV1 Check(SourceActorVersion version) => AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Notes", version);
            Require(Check(Notes).Ok && Check(NotesMore).Ok, "these can continue");
            Require(Check(NotesRow).States.All(one => one.Problem!.Contains("field 'items' changed its type")), "another field in a row");
            // A NaN keeps every bit, and -0.0 its sign. A type number that this runtime does not know stops the key.
            const string negativeZero = "8000000000000000", odd = "7FF8000000000123";
            Require(state.Split(negativeZero).Length == 2, "one -0.0");
            store.Bootstrap(new("tenant", "test", "Notes", "odd"), saved.Schema, Convert.FromHexString(state.Replace(negativeZero, odd)));
            store.Bootstrap(new("tenant", "test", "Notes", "unknown"), saved.Schema, Convert.FromHexString(state.Replace("746F74616C08", "746F74616C09")));
        }
        await using (var h = await Host.OpenAsync(file, NotesMore)) {
            await h.TellAsync("x", 3, "d");
            await h.TellAsync("full", 2, "b");
            Equal("full", (await h.RunAllAsync())?.Key, "it is too large again");
            h.Table.Resume("full", Resume.Discard);
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m4/0=0.4 0.2,牛乳,,nan,,c,,d, 0.1 NaN 0.2 0.30000000000000004 0.4 牛乳!????1.0- d!4.0-"], h.Of("x"), "carried");
            Same(["m3/0=0.2 0.1,a,,b, 0.1 0.2 a!??1.0- b!2.0-"], h.Of("full"), "without the message that was too large");
        }
        await using (var h = await Host.OpenAsync(file, Notes)) {
            await h.TellAsync("odd", 0, "b");
            await h.TellAsync("unknown", 0, "b");
            Equal("unknown", (await h.RunAllAsync())?.Key, "an unknown type");
        }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            Require(Convert.ToHexString(store.Activate(new("tenant", "test", "Notes", "odd")).Snapshot.State).Contains("7FF8000000000123"), "the same NaN");
            Equal(state.Replace("746F74616C08", "746F74616C09"), Convert.ToHexString(store.Activate(new("tenant", "test", "Notes", "unknown")).Snapshot.State), "left as it was");
        }
    }

    /// <summary>State that was saved before the store kept descriptions: enough for a conversion, unless there is an enum in it.</summary>
    private static async Task StateWithoutADescriptionIsConvertedIfItsBytesSayEnoughAsync()
    {
        var file = NewFile();
        using (var store = new AttoSqliteActorStoreV1(file)) {
            foreach (var (type, schema, state) in new[] {
                ("Ledger", "state:f444e88e2b382206d60b8078b2928e216f76a77caa87b3b33b15721a2796ea7e", "4154544F415330310000000300036C6F67030000000673746172742C0005636F756E7401000000000000000000036F64640200"),
                ("Gauge", "state:f5afa2eb362b005f6a529f2ff4c7314414f2ebb190ce4c51de08ac5a9359f884", "4154544F41533031000000020004756E6974040004466F6F7400056C6576656C04000448696768010000000000000002040004466F6F74") })
                store.Bootstrap(new("tenant", "test", type, "x"), schema, Convert.FromHexString(state));
        }
        await using (var h = await Host.OpenAsync(file, V2)) {
            await h.TellAsync("x", 0, "a");
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(Outputs("a"), h.Of("x"), "converted");
        }
        await using (var h = await Host.OpenAsync(file, GaugeMore)) {
            await h.TellAsync("x", 0, "a");
            Require((await h.RunAllAsync())?.Failure?.Message.Contains("field unit of the saved state holds an enum") == true, "the reason");
        }
        await using (var h = await Host.OpenAsync(file, Gauge)) { // the version that saved it knows its enums
            h.Table.Resume("x", Resume.Retry);
            Require(await h.RunAllAsync() is null, "nothing stops");
            Same(["m1/0=2", "m1/1=a"], h.Of("x"), "continued");
        }
        using (var store = new AttoSqliteActorStoreV1(file))
            Require(AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Gauge", GaugeMore).Ok, "and has left the description");
    }

    /// <summary>More keys than a compiled program may have actors, and then all of them again.</summary>
    private static async Task ManyKeysRunAsync()
    {
        // Every save waits for the drive, and macOS takes about 6 ms for that.
        var keys = OperatingSystem.IsMacOS() ? 200 : 5000;
        await using var h = await Host.OpenAsync(NewFile(), V1, shards: 8);
        for (var round = 0; round < 2; round++) {
            for (var k = 0; k < keys; k++) await h.TellAsync("k" + k, round, "a");
            Require(await h.RunAllAsync() is null, "nothing stops");
        }
        Equal(keys * 6, h.Out.Count, "outputs");
        Same(Outputs("a", "a"), h.Of("k" + (keys - 1)), "the last key");
    }

    /// <summary>The sender goes on until the shards have moved often enough, so a slow mover has time for it.</summary>
    private static async Task NothingIsLostRepeatedOrReorderedWhileShardsMoveAsync()
    {
        await using var h = await Host.OpenAsync(NewFile(), V1, V2);
        var keys = Enumerable.Range(0, 8).Select(i => "key-" + i).ToArray();
        const int each = 12, enoughMoves = 11;
        var (sent, moves) = (0, 0);
        static string TextOf(int n) => n % 4 == 0 ? "wait" : "t" + n;
        var clock = Stopwatch.StartNew();
        int Unanswered() => Volatile.Read(ref sent) - h.Out.Count / 3;
        bool MoreMoves() => Volatile.Read(ref moves) < enoughMoves && clock.Elapsed < TimeSpan.FromSeconds(60);
        var sender = Task.Run(async () => {
            for (var n = 1; n <= each || MoreMoves(); n++) {
                // Enough to keep the actors busy, and not more than they can answer.
                while (n > each && Unanswered() > 2 * keys.Length && MoreMoves()) await Task.Delay(1);
                foreach (var key in keys) {
                    await h.TellAsync(key, n - 1, TextOf(n));
                    Interlocked.Increment(ref sent);
                }
            }
        });
        bool Done() => sender.IsCompleted && h.Out.Count >= sent * 3
            || clock.Elapsed > TimeSpan.FromSeconds(100) || sender.IsFaulted;
        var carriers = Enumerable.Range(0, 2).Select(_ => Task.Run(async () => { while (!Done()) for (var s = 0; s < 4; s++) await h.Table.DispatchNextAsync(s); })).ToArray();
        for (var i = 0; !Done(); i++) {
            var (_, owner, epoch, _) = h.Table.Placement(i % 4);
            var target = owner == "a" ? "b" : "a";
            if ((i % 3 == 0 ? h.Table.TakeOver(i % 4, target, epoch) : (await h.Table.MoveAsync(i % 4, target, epoch))).Status == Durable.Ok) Interlocked.Increment(ref moves);
            await Task.Delay(3);
        }
        await Task.WhenAll([sender, .. carriers]).WaitAsync(TimeSpan.FromSeconds(60));
        var texts = Enumerable.Range(1, sent / keys.Length).Select(TextOf).ToArray();
        Require(texts.Length >= each, "messages for each key: " + texts.Length);
        foreach (var key in keys) Same(Outputs(texts), h.Of(key), key);
        Require(moves >= enoughMoves, "shards moved while busy: " + moves);
    }

    /// <summary>
    /// The process is killed at random moments, also while a receive waits or a
    /// conversion runs. Afterwards every message was applied once, in order.
    /// </summary>
    private static void KilledAtRandomMomentsNothingIsLostOrAppliedTwice(int kills, int seed)
    {
        const int messages = 120;
        var (random, killed, done) = (new Random(seed), 0, 0);
        // A fast machine finishes the messages before the last kill. It then starts again with a new file.
        for (; killed < kills; done++) OneLife();
        Console.WriteLine($"kills {killed}, files {done}");

        void OneLife() {
            var (file, log) = (NewFile(), Path.Combine(_folder, $"outputs{done}.log"));
            for (var run = 0; ; run++) {
                var start = new ProcessStartInfo(Environment.ProcessPath!) { RedirectStandardOutput = true };
                if (Path.GetFileNameWithoutExtension(Environment.ProcessPath) == "dotnet") start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "Ores.Net.DurableGeneralActors.dll"));
                foreach (var argument in new[] { "--child", file, log, messages.ToString(), new[] { "old", "both", "new", "both" }[run % 4] }) start.ArgumentList.Add(argument);
                using var child = Process.Start(start)!;
                if (killed < kills) {
                    Equal("ready", child.StandardOutput.ReadLine(), "child starts");
                    if (!child.WaitForExit(random.Next(5, 60))) { child.Kill(); killed++; } // SIGKILL
                }
                Require(child.WaitForExit(120_000), "child ends");
                if (child.ExitCode == 0) break;
                Equal(137, child.ExitCode, "killed, not failed");
            }
            var model = Outputs(Enumerable.Range(1, messages).Select(Text).ToArray());
            // A kill can cut a line short; the output is then delivered again in full.
            var seen = File.ReadAllLines(log).Where(line => line.EndsWith(';')).Select(line => line[..^1]).ToArray();
            foreach (var key in new[] { "x", "y" })
                Same(model, seen.Where(line => line.StartsWith(key + " ")).Select(line => line[2..]).Distinct(), $"{key} after {killed} kills, seed {seed}");
        }
    }

    private static string Text(int n) => n % 5 == 0 ? "wait" : "t" + n;

    /// <summary>The process that gets killed.</summary>
    internal static async Task ChildAsync(string file, string log, int messages, string versions)
    {
        await using var writer = new StreamWriter(new FileStream(log, FileMode.Append, FileAccess.Write, FileShare.Read)) { AutoFlush = true };
        writer.Write("\n");
        await using var h = await Host.OpenAsync(file, versions == "new" ? V2 : V1, versions == "old" ? V1 : V2, newer: V2);
        h.OnOutput = (key, output) => writer.Write($"{key} {output};\n");
        Console.WriteLine("ready");
        string[] keys = ["x", "y"];
        if (versions == "new") await h.Table.ConvertIdleAsync(null, 8);
        foreach (var key in keys) h.Table.Resume(key, Resume.Retry);
        for (var n = 1; n <= messages; n++) {
            foreach (var key in keys) await h.Table.TellAsync(key, "m" + n, Text(n));
            if (n % 3 != 0) continue;
            Require(await h.RunAllAsync() is null, "no key stops");
            var (_, owner, epoch, _) = h.Table.Placement(n % 4);
            await h.Table.MoveAsync(n % 4, owner == "a" ? "b" : "a", epoch);
        }
        await h.RunAllAsync();
    }

    /// <summary>Tells messages and runs them until it is killed. It says which it tries, and which were accepted.</summary>
    internal static async Task ShareAsync(string file)
    {
        using var says = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true };
        await using var h = await Host.OpenAsync(file, V1);
        for (var i = 0; i < 5; i++) h.Table.Resume("k" + i, Resume.Retry);
        for (var n = 0;; n++) {
            var (key, text) = ($"k{n % 5}", $"{n / 5}");
            says.Write($"?{key} {text}\n");
            Require(await h.Table.TellAsync(key, text, text) is Durable.Ok or Durable.Duplicate, "accepted");
            says.Write($"{key} {text}\n");
            if (n % 3 == 0) Require(await h.RunAllAsync() is null, "no key stops");
        }
    }

    internal static async Task RunAsync(int kills, int seed, string only = "")
    {
        _folder = Directory.CreateTempSubdirectory("atto-durable-").FullName;
        try {
            foreach (var check in new Func<Task>[] { StateAndUnreadMessagesSurviveARestartAsync, OldReceiptsAreRemovedAsync, KeysThatWereIdleForLongestAreDroppedAsync, SavesThatWaitShareATransactionAsync, ProcessesShareTheShardsAsync, AFailureStopsOnlyItsKeyAndNothingOfItLeavesAsync,
                ATakeoverDoesNotWaitForAReceiveThatWaitsAsync, AWaitingReceiveHoldsNoThreadAsync, OnStartRunsOnceForSeveralFirstMessagesAsync, ABlockConvertsSavedStateAndAnotherGoesBackAsync, AFailedBlockStopsTheKeyAndChangesNothingAsync,
                TwoVersionsRunSideBySideAsync, ATrialThatWasCutShortStopsOnlyWhatItSavedAsync, TheReportIsOpenMetricsAsync, OneKeyReceivesEveryTypeAsync, AVersionIsCheckedBeforeItRunsAsync, CodeThatCannotBeSavedIsRefusedAsync, SavedStateIsTheSameAsJavasAsync, EnumsAreTheSameAsJavasAsync, EnumsAreConvertedAsync, ArraysAreSavedAndCarriedAsync, TextAndDoublesAreSavedAndCarriedAsync, ADurableActorRunsOnlyWhereItIsStoredAsync, StateWithoutADescriptionIsConvertedIfItsBytesSayEnoughAsync,
                ManyKeysRunAsync, NothingIsLostRepeatedOrReorderedWhileShardsMoveAsync }) {
                if (!check.Method.Name.Contains(only)) continue;
                var clock = Stopwatch.StartNew();
                await check().WaitAsync(TimeSpan.FromMinutes(3));
                Console.WriteLine($"ok {check.Method.Name} {clock.ElapsedMilliseconds} ms");
            }
            if (kills > 0) await KilledAndFrozenProcessesShareTheShardsAsync(kills, seed).WaitAsync(TimeSpan.FromMinutes(10));
            if (kills > 0) KilledAtRandomMomentsNothingIsLostOrAppliedTwice(kills, seed);
        }
        finally { Directory.Delete(_folder, recursive: true); }
        Console.WriteLine($"PASS saved general actors kills={kills}");
    }
}

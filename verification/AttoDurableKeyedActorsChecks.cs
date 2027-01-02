using System.Collections.Concurrent;
using System.Diagnostics;
using Atto.Generated;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Durable = Ores.Net.Runtime.Deploy.AttoDurableStatusV1;
using Key = Ores.Net.Runtime.Deploy.AttoDurableKeyStateV1;
using Resume = Ores.Net.Runtime.Deploy.AttoDurableResumeV1;

/// <summary>
/// Durable keyed actors on a real SQLite file: the scenarios of Java's
/// AttoDurableKeyedActorsGuestTest. The actor is the shared migration program
/// v1.atto, compiled. It replies total * 1000 + count * 10 + 7, so a message
/// that was lost, repeated or reordered shows in the replies.
/// </summary>
internal static partial class AttoDurableKeyedActorsChecks
{
    public const string ChildFlag = "--durable-keyed-actors-child";
    private static readonly ActorCodeGenerationV1 Counter = Counter_M1.Generation;
    private static int _files;
    private static string _folder = "";

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("durable keyed actors: " + label);
    }

    private static void Equal<T>(T expected, T actual, string label)
        => Require(EqualityComparer<T>.Default.Equals(expected, actual), $"{label}: expected {expected}, got {actual}");

    private static string NewFile() => Path.Combine(_folder, $"{_files++}.db");

    /// <summary>The replies to a key's messages, in order.</summary>
    private static string[] Replies(params (string Id, long Add)[] messages)
    {
        long total = 0, count = 0;
        return messages.Select(m => $"{m.Id}/0={(total += m.Add) * 1000 + ++count * 10 + 7}").ToArray();
    }

    /// <summary>Fails or watches chosen calls of the real store.</summary>
    private sealed class Faults(IAttoDurableActorStoreV1 real) : IAttoDurableActorStoreV1
    {
        public bool BeforeCommit, AfterCommit, Acknowledging, Reading, Removing;
        public int Commits;

        private static void Fail(ref bool armed, string how)
        {
            if (!armed) return;
            armed = false;
            throw new InvalidOperationException(how);
        }

        public bool Exists(AttoDurableAddressV1 a) => real.Exists(a);
        public void DescribeState(string schema, string descriptor) => real.DescribeState(schema, descriptor);
        public string? StateDescription(string schema) => real.StateDescription(schema);
        public bool Bootstrap(AttoDurableAddressV1 a, string schema, byte[] state) => real.Bootstrap(a, schema, state);
        public bool Enqueue(AttoDurableAddressV1 a, AttoDurableRecordV1 message) => real.Enqueue(a, message);
        public AttoDurableActivationV1 Activate(AttoDurableAddressV1 a) => real.Activate(a);
        public void Commit(AttoDurableAddressV1 a, long epoch, string consumed, AttoDurableSnapshotV1 next, IReadOnlyList<AttoDurableRecordV1> outputs, string? convertedFrom)
        {
            Fail(ref BeforeCommit, "disk full");
            real.Commit(a, epoch, consumed, next, outputs, convertedFrom);
            Commits++;
            Fail(ref AfterCommit, "connection lost");
        }
        public AttoDurableReceiptPassV1 BeginReceiptPass(long now, long acceptedUntil)
        {
            Fail(ref Removing, "no such table");
            return real.BeginReceiptPass(now, acceptedUntil);
        }
        public AttoDurableReceiptPassV1? ForgetReceipts(string t, string d, string a, AttoDurableReceiptPassV1 pass, int limit) =>
            real.ForgetReceipts(t, d, a, pass, limit);
        public IReadOnlyList<string> SavedByOthers(string t, string d, string a, string schema, string after, int limit) =>
            real.SavedByOthers(t, d, a, schema, after, limit);
        public void Convert(AttoDurableAddressV1 a, long epoch, AttoDurableSnapshotV1 next, string from)
        {
            Fail(ref BeforeCommit, "disk full");
            real.Convert(a, epoch, next, from);
        }
        public IReadOnlyList<AttoDurableSavedStatesV1> SavedStates(string t, string d, string a)
        {
            Fail(ref Reading, "cannot read");
            return real.SavedStates(t, d, a);
        }
        public AttoDurableBacklogV1 Backlog(string t, string d, string a) => real.Backlog(t, d, a);
        public IReadOnlyList<AttoDurableWaitingMessagesV1> WaitingMessages(string t, string d, string a) => real.WaitingMessages(t, d, a);
        public void Acknowledge(AttoDurableAddressV1 a, long epoch, string outputId)
        {
            Fail(ref Acknowledging, "connection lost");
            real.Acknowledge(a, epoch, outputId);
        }
    }

    /// <summary>One process's worth of owners: two nodes, a connection of its own and a table.</summary>
    private sealed class Host : IDisposable
    {
        private readonly int _shards;
        private readonly AttoSqliteActorStoreV1 _sqlite;
        private readonly List<(OresVmHost Host, OresVmHost.IsolateHandle Isolate)> _nodes = new();
        public readonly Faults Store;
        /// <summary>At first.</summary>
        public readonly AttoShardNodeV1[] Nodes;
        public readonly AttoDurableKeyedActorsV1 Table;
        public readonly List<(string Key, string Output)> Out = new();
        public Action<string, string>? OnOutput;

        public AttoDurableMoveV1 MoveAndWait(int shard, string to, long epoch) =>
            Task.Run(async () => await Table.MoveAsync(shard, to, epoch)).GetAwaiter().GetResult();

        public Host(string file, ActorCodeGenerationV1? code = null, int shards = 4, TimeSpan? deadline = null,
            ActorCodeGenerationV1? newer = null, ActorCodeGenerationV1? codeOfB = null)
        {
            _shards = shards;
            _sqlite = new(file);
            Store = new(_sqlite);
            Nodes = new[] { "a", "b" }.Select(name => Node(name, (name == "b" ? codeOfB : null) ?? code ?? Counter)).ToArray();
            Table = new(Store, "tenant", "test", "Counter", shards, Nodes, (key, id, value) => {
                lock (Out) Out.Add((key, $"{id}={value}"));
                OnOutput?.Invoke(key, id);
            }, deadline, newer);
        }

        /// <summary>A new isolate for a node.</summary>
        public AttoShardNodeV1 Node(string name, ActorCodeGenerationV1 code)
        {
            var host = new OresVmHost(maxTenants: 1);
            var isolate = host.CreateIsolate(name, maxActors: 64);
            host.Start(isolate);
            _nodes.Add((host, isolate));
            return new AttoShardNodeV1(name, host, host.CreateTrustedScheduler(), isolate, code);
        }

        public string[] Of(string key) { lock (Out) return Out.Where(o => o.Key == key).Select(o => o.Output).ToArray(); }

        public AttoDurableTurnV1 RunAll()
        {
            AttoDurableTurnV1 last = new(Durable.Idle);
            for (var shard = 0; shard < _shards; shard++)
                for (AttoDurableTurnV1 turn; (turn = Table.DispatchNext(shard)).Status != Durable.Idle; last = turn)
                    if (turn.Status is not (Durable.Ok or Durable.Stopped)) throw new Exception("durable: " + turn);
            return last;
        }

        public string Other(int shard) => Table.Placement(shard).Owner == "a" ? "b" : "a";
        public int Actors() => _nodes.Sum(node => node.Host.ActorsForTest(node.Isolate).Length);
        public void Dispose() { Table.Dispose(); _sqlite.Dispose(); }
    }

    private static void Refused<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { return; }
        throw new Exception("durable: not refused: " + label);
    }

    private static void ShardClaimFencesBeforeActivation()
    {
        var file = NewFile();
        using var writer = new AttoSqliteActorStoreV1(file);
        using var mover = new AttoSqliteActorStoreV1(file);
        var key = new AttoDurableAddressV1("tenant", "domain", "counter", "k");
        var lease = TimeSpan.FromMinutes(1);
        var first = writer.Share("tenant", "domain", "counter", "A", 1, lease, []).Claims.Single();
        Require(writer.Bootstrap(key, "counter", [0]), "provision");
        var active = writer.Activate(key, first);
        Require(writer.Enqueue(key, new("one", [1])) && writer.Enqueue(key, new("two", [2])), "inputs");
        Equal(first, mover.Share("tenant", "domain", "counter", "A", 1, lease, []).Claims.Single(), "renew");
        writer.Commit(key, active.Epoch, "one", new("counter", 1, [1]), [new("one/0", [1])]);
        void Commit(long epoch) => writer.Commit(key, epoch, "two", new("counter", 2, [2]), []);

        var again = mover.Share("tenant", "domain", "counter", "A", 1, lease, [0]).Claims.Single();
        Require(again.Epoch > first.Epoch, "new epoch");
        Refused<InvalidOperationException>(() => Commit(active.Epoch), "same owner, newer shard");
        Refused<InvalidOperationException>(() => writer.Acknowledge(key, active.Epoch, "one/0"), "old ack");
        Refused<InvalidOperationException>(() => writer.Activate(key, first), "old activation");
        var renewed = writer.Activate(key, again);
        mover.Leave("tenant", "domain", "counter", "A");
        Refused<InvalidOperationException>(() => Commit(renewed.Epoch), "owner left");
        var replacement = mover.Share("tenant", "domain", "counter", "B", 1, lease, []).Claims.Single();
        Refused<InvalidOperationException>(() => Commit(renewed.Epoch), "transfer before activation");
        var next = mover.Activate(key, replacement);
        Require(next.Snapshot.State is [1] && next.Inbox is [{ Id: "two" }] && next.Outbox is [{ Id: "one/0" }],
            "committed state, pending input and output preserved");
        mover.Acknowledge(key, next.Epoch, "one/0");
        mover.Commit(key, next.Epoch, "two", new("counter", 2, [2]), []);
        mover.Leave("tenant", "domain", "counter", "B");
        var local = writer.Activate(key);
        Require(local.Snapshot.State is [2] && local.Inbox.Count == 0 && local.Outbox.Count == 0, "settled once");

        // A process that renews too late keeps its shard when nobody took it, so its work goes on.
        var kept = new AttoDurableAddressV1("tenant", "domain", "late", "k");
        var held = writer.Share("tenant", "domain", "late", "E", 1, TimeSpan.FromMilliseconds(1), []).Claims.Single();
        Require(writer.Bootstrap(kept, "counter", [0]), "provision before a late renewal");
        var running = writer.Activate(kept, held);
        Require(writer.Enqueue(kept, new("one", [1])), "input before a late renewal");
        Thread.Sleep(20);
        Equal(held, writer.Share("tenant", "domain", "late", "E", 1, lease, []).Claims.Single(), "a late renewal");
        writer.Commit(kept, running.Epoch, "one", new("counter", 1, [1]), []);

        var high = new AttoDurableAddressV1("tenant", "domain", "shrink", "high");
        var orphan = writer.Share("tenant", "domain", "shrink", "C", 2, TimeSpan.FromMilliseconds(1), [])
            .Claims.Single(c => c.Shard == 1);
        Require(writer.Bootstrap(high, "counter", [0]), "provision before resizing");
        var before = writer.Activate(high, orphan);
        Require(writer.Enqueue(high, new("late", [1])), "input before resizing");
        Thread.Sleep(20);
        var sole = mover.Share("tenant", "domain", "shrink", "D", 1, lease, []).Claims.Single();
        Require(!writer.Holds("tenant", "domain", "shrink", orphan), "retired shard");
        Refused<InvalidOperationException>(() => writer.Commit(high, before.Epoch, "late", new("counter", 1, [1]), []),
            "obsolete shard after resize");
        var recovered = mover.Activate(high, sole);
        Require(recovered.Snapshot.Version == 0 && recovered.Inbox is [{ Id: "late" }], "recover resized key");
        mover.Leave("tenant", "domain", "shrink", "D");
        var grown = writer.Share("tenant", "domain", "shrink", "C", 2, lease, []).Claims;
        Require(grown.Any(c => c.Shard == 1 && c.Epoch > orphan.Epoch), "regrown shard has a later epoch");
    }

    private static void StateAndUnreadMessagesSurviveARestart()
    {
        var file = NewFile();
        var all = Replies(("m1", 5), ("m2", -7), ("m3", 9), ("m4", 1));
        using (var h = new Host(file)) {
            Equal(Durable.Ok, h.Table.Tell("k", "m1", 5), "m1");
            Equal(Durable.Ok, h.Table.Tell("k", "m2", -7), "m2");
            Equal(Durable.Duplicate, h.Table.Tell("k", "m1", 5), "a repeat");
            h.RunAll();
            Equal(Durable.Duplicate, h.Table.Tell("k", "m1", 5), "a repeat after it ran");
            Equal(Durable.Idle, h.RunAll().Status, "does not run again");
            Refused<ArgumentException>(() => h.Table.Tell("k", "m1", 6), "an id reused with another value");
            Equal(Durable.Ok, h.Table.Tell("k", "m3", 9), "m3"); // stored, not run
            Require(h.Of("k").SequenceEqual(all.Take(2)), "replies");
        }
        using (var h = new Host(file)) {
            Equal(Key.Idle, h.Table.KeyStatus("k").State, "not touched yet");
            Equal(Durable.Ok, h.Table.Tell("k", "m4", 1), "m4");
            h.RunAll();
            Require(h.Of("k").SequenceEqual(all.Skip(2)),
                "counts on: " + string.Join(' ', h.Of("k")));
            Equal(1, h.Actors(), "one actor");
            h.Table.Dispose();
            Equal(0, h.Actors(), "dispose retires it");
            Equal(Durable.Closed, h.Table.Tell("k", "m5"), "closed");
            Equal(Durable.Closed, h.Table.DispatchNext(0).Status, "closed to turns");
        }
    }

    private static void TheReportShowsWhatWaitsAndWhatStopped()
    {
        using var h = new Host(NewFile());
        h.Store.Removing = true; // the first turn looks for old ids
        foreach (var key in (string[])["a", "b", "c"]) h.Table.Tell(key, "m1", 1);
        h.RunAll();
        Equal("no such table", h.Table.Report(0).RemovalProblem, "why ids stay");
        h.Store.BeforeCommit = true;
        h.Table.Tell("b", "m2", 2);
        h.RunAll();
        h.Table.Tell("b", "m3", 3);
        h.Store.Acknowledging = true;
        h.Table.Tell("c", "m2", 2);
        h.RunAll();
        h.Table.Tell("a", "m2", 2);
        h.RunAll();
        var all = h.Table.Report(9);
        Require(all.StoppedKeys.Select(one => one.Key).Order().SequenceEqual(["b", "c"]), "who stopped");
        foreach (var one in all.StoppedKeys) {
            Equal(h.Table.ShardOf(one.Key), one.Shard, "its shard");
            Equal(h.Table.KeyStatus(one.Key).Reason, one.Reason, "why");
        }
        Equal(1, h.Table.Report(1).StoppedKeys.Count, "no more than asked for");
        Equal((4, 1L, 2L, 2L, 1L), (all.Shards, all.Active, all.Stopped, all.WaitingMessages, all.WaitingOutputs), "the numbers");
        // 7 accepted, 6 run and one of them in vain, 5 delivered and one of them in vain
        Equal((7L + 6 + 5, 2L), (all.Saves.Count, all.Saves.Failed), "saves");
        Require(all.Saves.Nanoseconds > 0, "they took time");
        h.Table.Resume("b", AttoDurableResumeV1.Retry);
        h.Table.Resume("c", AttoDurableResumeV1.Retry);
        h.RunAll();
        all = h.Table.Report(9);
        Equal((0L, 0L, 0L), (all.Stopped, all.WaitingMessages, all.WaitingOutputs), "nothing waits");
    }

    private static void AMoveKeepsStateAndOrder()
    {
        using var h = new Host(NewFile());
        var keys = Enumerable.Range(0, 20).Select(i => "key-" + i).ToArray();
        foreach (var key in keys) h.Table.Tell(key, "m1", 1);
        h.RunAll();
        foreach (var key in keys) h.Table.Tell(key, "m2", 2);
        for (var shard = 0; shard < 4; shard++) {
            var to = h.Other(shard);
            Equal(new(Durable.Ok, 2), h.Table.Move(shard, to, 1), "move");
            Equal(new(shard, to, 2, false), h.Table.Placement(shard), "placement");
            Equal(new(Durable.Ok, 2), h.Table.Move(shard, to, 2), "already there");
            Equal(new(Durable.StaleEpoch, 2), h.Table.Move(shard, to, 1), "stale move");
        }
        foreach (var key in keys) h.Table.Tell(key, "m3", 3);
        h.RunAll();
        foreach (var key in keys) Require(h.Of(key).SequenceEqual(Replies(("m1", 1), ("m2", 2), ("m3", 3))), key);
        Equal(keys.Length, h.Actors(), "one actor per key, none left behind");
    }

    /// <summary>The handler hangs in "hang" mode, so a test can act while a message runs.</summary>
    private static ActorCodeGenerationV1 Hanging(ManualResetEventSlim entered, ManualResetEventSlim release, StrongBoxBool hang) =>
        Counter with { Dispatch = scope => {
            var reply = Counter.Dispatch(scope);
            if (!Volatile.Read(ref hang.Value)) return reply;
            entered.Set();
            Require(release.Wait(30_000), "released");
            return reply;
        } };

    private sealed class StrongBoxBool { public bool Value; }

    private static void ATakeoverRunsTheUnfinishedMessageAgain()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var hang = new StrongBoxBool { Value = true };
        using var h = new Host(NewFile(), Hanging(entered, release, hang), shards: 1, deadline: TimeSpan.FromMilliseconds(50));
        h.Table.Tell("k", "m1", 1);
        var stuck = Task.Run(() => h.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running");
        Volatile.Write(ref hang.Value, false);
        Equal(Durable.Busy, h.Table.DispatchNext(0).Status, "one message at a time");
        Equal(new(Durable.Busy, 1), h.Table.Move(0, "b", 1), "a move does not wait");
        Equal(new(Durable.Busy, 1), h.MoveAndWait(0, "b", 1), "MoveAsync waits, and gives up");
        Equal(new(Durable.Ok, 2), h.Table.TakeOver(0, "b", 1), "a takeover does not wait");
        // On the new owner, while the old one is still in its handler.
        Equal(new(Durable.Ok, "k"), h.Table.DispatchNext(0), "the message runs again");
        Equal(Durable.Ok, h.Table.Tell("k", "m2", 2), "a new message");
        Equal(new(Durable.Ok, "k"), h.Table.DispatchNext(0), "runs too");
        release.Set();
        Equal(new(Durable.StaleEpoch, "k"), stuck.GetAwaiter().GetResult(), "the old owner's turn is void");
        Require(h.Of("k").SequenceEqual(Replies(("m1", 1), ("m2", 2))), string.Join(' ', h.Of("k")));
        Equal(1, h.Actors(), "the old actor is retired when its handler returns");
    }

    private static void AReplacedProcessCannotSaveOrSend()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var file = NewFile();
        using var old = new Host(file, Hanging(entered, release, new() { Value = true }), shards: 1);
        old.Table.Tell("k", "m1", 1);
        var late = Task.Run(() => old.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running");
        using var next = new Host(file, shards: 1);
        next.Table.Resume("k", Resume.Retry);
        next.RunAll();
        release.Set();
        Equal(Durable.Stopped, late.GetAwaiter().GetResult().Status, "the late commit is refused");
        Equal(0, old.Of("k").Length, "and its reply does not leave");
        Require(old.Table.KeyStatus("k").Reason.Contains("no longer owns"), old.Table.KeyStatus("k").Reason);
        next.Table.Tell("k", "m2", 2);
        next.RunAll();
        Require(next.Of("k").SequenceEqual(Replies(("m1", 1), ("m2", 2))), string.Join(' ', next.Of("k")));
    }

    private static void ACrashStopsOnlyItsKey()
    {
        var code = Counter with { Dispatch = scope => scope.Mail == 13 ? throw new DivideByZeroException() : Counter.Dispatch(scope) };
        using var h = new Host(NewFile(), code, shards: 1);
        h.Table.Tell("bad", "m1", 1);
        h.Table.Tell("bad", "m2", 13);
        h.Table.Tell("bad", "m3", 3);
        h.Table.Tell("good", "m1", 1);
        Require(h.RunAll() is { Status: Durable.Stopped, Key: "bad", Failure: DivideByZeroException }, "reported");
        Equal(Key.Stopped, h.Table.KeyStatus("bad").State, "stopped");
        Equal(Durable.Ok, h.Table.Tell("bad", "m4", 4), "still accepts");
        Equal(Durable.Idle, h.RunAll().Status, "but does not run");
        Equal(1, h.Actors(), "the crashed actor is retired");
        h.Table.Resume("bad", Resume.Retry);
        Equal(Durable.Stopped, h.RunAll().Status, "a retry crashes again");
        h.Table.Resume("bad", Resume.Discard);
        h.RunAll();
        Require(h.Of("bad").SequenceEqual(Replies(("m1", 1), ("m3", 3), ("m4", 4))), string.Join(' ', h.Of("bad")));
        Equal(1, h.Of("good").Length, "its neighbour ran");
        Equal(Durable.Ok, h.Table.Resume("never seen", Resume.Discard), "nothing to resume");
        Equal(Durable.Idle, h.RunAll().Status, "nothing to run");
    }

    /// <summary>Whatever fails, a message is applied once, and a reply is repeated only with the same id and value.</summary>
    private static void FailuresAroundTheCommitNeitherLoseNorRepeatAMessage()
    {
        foreach (var (arm, repeated, label) in new (Action<Host>, bool, string)[] {
            (h => h.Store.BeforeCommit = true, false, "before the commit"),
            (h => h.Store.AfterCommit = true, false, "after the commit"),
            (h => h.Store.Acknowledging = true, true, "after delivery"),
            (h => h.OnOutput = (_, _) => { h.OnOutput = null; throw new IOException("receiver is gone"); }, true, "in the sink") }) {
            using var h = new Host(NewFile(), shards: 1);
            h.Table.Tell("k", "m1", 1);
            h.Table.Tell("k", "m2", 2);
            h.Table.Tell("k", "m3", 3);
            h.Table.DispatchNext(0);
            arm(h);
            Equal(Durable.Stopped, h.RunAll().Status, label);
            Equal(0, h.Actors(), label + ": retired");
            h.Table.Resume("k", Resume.Retry);
            h.RunAll();
            var (one, two, three) = (Replies(("m1", 1), ("m2", 2), ("m3", 3)) is [var x, var y, var z]) ? (x, y, z) : default;
            string[] expected = repeated ? [one, two, two, three] : [one, two, three];
            Require(h.Of("k").SequenceEqual(expected), label + ": " + string.Join(' ', h.Of("k")));
            Equal(3, h.Store.Commits, label + ": commits");
        }
    }

    private static void TheSinkMaySendAndTakeOver()
    {
        var file = NewFile();
        using (var h = new Host(file, shards: 1)) {
            h.OnOutput = (_, _) => {
                Equal(Durable.Busy, h.Table.DispatchNext(0).Status, "a turn inside a turn");
                Equal(new(Durable.Busy, 1), h.Table.Move(0, "b", 1), "a move inside a turn");
                h.OnOutput = null;
                h.Table.Tell("k", "m2", 2);
                Equal(new(Durable.Ok, 2), h.Table.TakeOver(0, "b", 1), "a takeover inside a turn");
            };
            h.Table.Tell("k", "m1", 1);
            h.RunAll();
            Require(h.Of("k").SequenceEqual(Replies(("m1", 1), ("m2", 2))), string.Join(' ', h.Of("k")));
            Equal(1, h.Actors(), "the first actor is retired");
            h.Store.Acknowledging = true; // leaves m3's reply to the next owner
            h.Table.Tell("k", "m3", 3);
            h.RunAll();
        }
        using (var h = new Host(file, shards: 1)) {
            // The key has no message, only an unsent reply. The sink answers it with a message.
            h.OnOutput = (_, _) => { h.OnOutput = null; h.Table.Tell("k", "m4", 4); };
            h.Table.Resume("k", Resume.Retry);
            h.RunAll();
            Require(h.Of("k").SequenceEqual(Replies(("m1", 1), ("m2", 2), ("m3", 3), ("m4", 4)).Skip(2)), string.Join(' ', h.Of("k")));
        }
    }

    private static void StateOfAnotherSchemaIsRefusedAndKept()
    {
        var file = NewFile();
        using (var h = new Host(file)) { h.Table.Tell("k", "m1", 1); h.RunAll(); }
        using (var h = new Host(file, Counter_M2.Generation with { UpgradesFrom = null })) {
            h.Table.Tell("k", "m2", 2);
            var reason = h.RunAll().Failure?.Message ?? "";
            Require(reason.Contains("another state schema: removed field total, removed field scratch"), reason);
            Equal(0, h.Actors(), "the actor that could not start is gone");
        }
        using (var h = new Host(file)) {
            h.Table.Resume("k", Resume.Retry);
            h.RunAll();
            Require(h.Of("k").SequenceEqual(Replies(("m1", 1), ("m2", 2)).Skip(1)), "the old code still reads it");
        }
        using var sqlite = new AttoSqliteActorStoreV1(NewFile());
        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("n");
        AttoShardNodeV1 Node(string name, ActorCodeGenerationV1 code) => new(name, host, host.CreateTrustedScheduler(), isolate, code);
        void Open(string type, params AttoShardNodeV1[] nodes) => new AttoDurableKeyedActorsV1(sqlite, "t", "d", type, 1, nodes, (_, _, _) => { });
        Refused<ArgumentException>(() => Open("Counter"), "no nodes");
        Refused<ArgumentException>(() => Open("Other", Node("a", Counter)), "other type");
        Refused<ArgumentException>(() => Open("Counter", Node("a", Counter), Node("a", Counter)), "duplicate node");
        Refused<ArgumentException>(() => Open("Counter", Node("a", Counter), Node("b", Counter_M3.Generation)), "a version without a way back");
        Refused<ArgumentException>(() => Open("Counter", Node("a", Counter), Node("b", OtherMail(Counter))), "other messages");
    }

    /// <summary>Send the messages, named after their position in the key's life, and check the last reply or the reason it stopped.</summary>
    private static void Run(string file, ActorCodeGenerationV1 code, string key, int first, string last, params long[] messages)
        => Run(file, code, null, key, first, last, messages);

    private static void Run(string file, ActorCodeGenerationV1 code, ActorCodeGenerationV1? newer, string key, int first,
        string last, params long[] messages)
    {
        using var h = new Host(file, code, newer: newer);
        for (var i = 0; i < messages.Length; i++) h.Table.Tell(key, "m" + (first + i), messages[i]);
        h.Table.Resume(key, Resume.Retry);
        h.RunAll();
        var end = h.Table.KeyStatus(key).Reason;
        if (end == "") end = h.Of(key)[^1];
        Require(end.Contains(last), $"{key} from message {first}: {end}, not {last}");
    }

    /// <summary>The same files and numbers as in atto-source.java's AttoDurableKeyedActorsGuestTest.</summary>
    private static void AnUpgradeBlockConvertsSavedStateAndADowngradeBlockGoesBack()
    {
        var (file, v1, v2) = (NewFile(), Counter, Counter_M2.Generation);
        Run(file, v1, "k", 1, "m2/0=10027", 4, 6); // total 10, count 2, scratch 7
        Run(file, v1, "quiet", 1, "m1/0=1017", 1);
        Run(file, v2, "k", 3, "m3/0=12035", 2);    // sum 12, count 3, average 10 / 2
        Run(file, v2, "k", 4, "m4/0=13045", 1);    // saved as the new version's: not converted again
        Run(file, v1, "quiet", 2, "m2/0=3027", 2); // v2 never ran this key, so nothing changed for it
        Run(file, v1, "k", 5, "another state schema", 1);
        Run(file, v1, v2, "quiet", 3, "m3/0=6037", 3);
        Run(file, v1, v2, "k", 5, "m5/0=14055");   // scratch 5 comes from the downgrade block
        Run(file, v1, "k", 6, "m6/0=15065", 1);    // it is v1's own state again
    }

    private static void AFailedConversionStopsTheKeyAndChangesNothing()
    {
        var file = NewFile();
        Run(file, Counter, "k", 1, "m1/0=13017", 13);
        using (var h = new Host(file, Counter_M3.Generation)) { // its block divides by total - 13
            h.Table.Tell("k", "m2", 1);
            Require(h.RunAll().Failure?.Message.Contains("the migration block failed") == true, "stopped");
            Equal(0, h.Actors(), "no actor is left behind");
            h.Table.Resume("k", Resume.Discard); // drops m2; the state stays v1's
            h.Table.Tell("k", "m3", 2);
            Require(h.RunAll().Failure?.Message.Contains("the migration block failed") == true, "stopped again");
        }
        Run(file, Counter_M2.Generation, "k", 3, "m3/0=15033"); // average 13 / 1
        // v3 has no way from v2's state. v5 does, and does not run on_start, which would set origin to 100.
        Run(file, Counter_M3.Generation, "k", 4, "removed field average", 1);
        Run(file, Counter_M5.Generation, "k", 4, "m4/0=16017"); // origin is minus the average, -13
    }

    private static void AFailureDuringTheConversionIsNotHalfDone()
    {
        var file = NewFile();
        Run(file, Counter, "k", 1, "m1/0=4017", 4);
        using (var h = new Host(file, Counter_M2.Generation)) {
            h.Store.BeforeCommit = true;
            h.Table.Tell("k", "m2", 2);
            Equal(Durable.Stopped, h.RunAll().Status, "not saved");
        }
        Run(file, Counter, "k", 3, "m2/0=6027"); // the earlier version can still continue it
        using (var h = new Host(file, Counter_M2.Generation)) {
            h.Store.AfterCommit = true; // saved and converted, but the table does not know
            h.Table.Tell("k", "m3", 3);
            Equal(Durable.Stopped, h.RunAll().Status, "unknown");
            h.Table.Resume("k", Resume.Retry);
            h.Table.Tell("k", "m4", 1);
            h.RunAll();
            Require(h.Of("k").SequenceEqual(["m3/0=9033", "m4/0=10043"]), string.Join(' ', h.Of("k")));
        }
    }

    private static ActorCodeGenerationV1 OtherMail(ActorCodeGenerationV1 code) =>
        code with { ImageId = code.ImageId + "-no-mail", ProtocolCanonical = code.ProtocolCanonical.Replace("|on_message(int)", "|on_message()") };

    private static void AVersionIsTriedOnOneShardAndTakenBack()
    {
        var file = NewFile();
        using (var h = new Host(file, codeOfB: Counter_M2.Generation, shards: 8)) {
            for (var shard = 0; shard < 8; shard++) Equal("a", h.Table.Placement(shard).Owner, "starts on the first version");
            var tried = h.Table.ShardOf("k");
            string Find(string prefix, bool same) =>
                Enumerable.Range(0, 1000).Select(i => prefix + i).First(key => h.Table.ShardOf(key) == tried == same);
            var (quiet, other, fresh) = (Find("q", true), Find("o", false), Find("n", true));
            void Tell(string key, string id, long add, string last)
            {
                h.Table.Tell(key, id, add);
                h.RunAll();
                var end = h.Table.KeyStatus(key).Reason;
                Equal(last, end == "" ? h.Of(key)[^1] : end, key);
            }
            foreach (var key in new[] { "k", quiet, other }) Tell(key, "m1", 4, "m1/0=4017");
            Equal(new(Durable.Ok, 2), h.Table.Move(tried, "b", 1), "to the new version");
            Tell("k", "m2", 2, "m2/0=6024");     // v2: the average of the state before is 4
            Tell(other, "m2", 2, "m2/0=6027");   // v1: scratch is 7
            h.Table.Tell(fresh, "m1", 1);        // starts as v2's
            h.RunAll();
            Refused<InvalidOperationException>(() => h.Table.ConvertIdle(null, 8), "converting for two versions");
            Equal(new(Durable.Ok, 3), h.Table.Move(tried, "a", 2), "and back");
            Tell("k", "m3", 1, "m3/0=7035");     // v2's downgrade block sets scratch to 5
            Tell(quiet, "m2", 1, "m2/0=5027");   // never ran on v2
            Tell(fresh, "m2", 1, "m2/0=2025");
        }
        Run(file, Counter, "k", 4, "m4/0=8045", 1); // all of it is v1's again
    }

    private static readonly AttoDurableRemovedV1 Removed = new(Durable.Ok);

    private static void ARunningTableGetsANewVersionAndForgetsTheOldOne()
    {
        using var h = new Host(NewFile(), shards: 8);
        h.Table.Tell("k", "m1", 4);
        h.RunAll();
        var c = h.Node("c", Counter_M2.Generation);
        h.Table.AddNode(c);
        Refused<ArgumentException>(() => h.Table.AddNode(c), "the same name again");
        Refused<ArgumentException>(() => h.Table.AddNode(h.Node("d", Counter_M3.Generation)), "a version without a way back");
        Require(h.Table.Nodes.Order().SequenceEqual(["a", "b", "c"]), "nodes: " + string.Join(' ', h.Table.Nodes));
        Equal(new(Durable.Busy, "it owns shards"), h.Table.RemoveNode("a"), "an owner");
        for (var shard = 0; shard < 8; shard++) Equal(Durable.Ok, h.Table.Move(shard, "c", 1).Status, "move");
        Equal(Removed, h.Table.RemoveNode("a"), "a");
        Equal(Removed, h.Table.RemoveNode("b"), "b");
        Equal(new(Durable.Busy, "it owns shards"), h.Table.RemoveNode("c"), "the only one");
        Refused<ArgumentException>(() => h.Table.Move(0, "a", 2), "a move to a node that is gone");
        h.Table.Tell("k", "m2", 2);
        h.Table.Tell("new", "m1", 1);
        h.RunAll();
        Equal("m2/0=6024", h.Of("k")[^1], "converted");
        Equal(1, h.Of("new").Length, "a new key");
        h.OnOutput = (_, _) => {
            Equal(new(Durable.Busy, "the sink cannot change the nodes"), h.Table.RemoveNode("c"), "removing from the sink");
            Refused<InvalidOperationException>(() => h.Table.AddNode(c), "adding from the sink");
        };
        h.Table.Tell("k", "m3", 1);
        Equal(new(Durable.Ok, "k"), h.RunAll(), "the sink was refused without waiting");
    }

    private static void AVersionStaysWhileSavedActorsNeedItsDowngradeBlock()
    {
        using var h = new Host(NewFile(), shards: 8);
        h.Table.Tell("k", "m1", 4);
        h.RunAll();
        h.Table.AddNode(h.Node("c", Counter_M2.Generation));
        h.Table.AddNode(h.Node("d", Counter_M2.Generation));
        var shard = h.Table.ShardOf("k");
        h.Table.Move(shard, "c", 1);
        h.Table.Tell("k", "m2", 2);
        h.RunAll();
        h.Table.Move(shard, "a", 2);
        Equal(Removed, h.Table.RemoveNode("c"), "d has the same version");
        Equal(new(Durable.Busy, "1 saved actors still need its downgrade block", 1), h.Table.RemoveNode("d"), "the last with the block");
        Equal(1, h.Table.ConvertIdle(null, 10).Converted, "converted back");
        Equal(Removed, h.Table.RemoveNode("d"), "not needed any more");
        h.Table.Tell("k", "m3", 1);
        h.RunAll();
        Equal("m3/0=7035", h.Of("k")[^1], "goes on");
    }

    private static void ANodeStaysWhileAMessageRunsOnIt()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var hang = new StrongBoxBool { Value = true };
        using var h = new Host(NewFile(), Hanging(entered, release, hang), shards: 1);
        h.Table.Tell("k", "m1", 1);
        var stuck = Task.Run(() => h.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running");
        Volatile.Write(ref hang.Value, false);
        Equal(new(Durable.Ok, 2), h.Table.TakeOver(0, "b", 1), "takeover");
        Equal(new(Durable.Busy, "a message still runs on it"), h.Table.RemoveNode("a"), "its code is in use");
        Equal(new(Durable.Ok, 3), h.Table.Move(0, "a", 2), "a refused removal changes nothing");
        Equal(new(Durable.Ok, 4), h.Table.Move(0, "b", 3), "and back");
        release.Set();
        Equal(Durable.StaleEpoch, stuck.GetAwaiter().GetResult().Status, "the old turn is void");
        Equal(Removed, h.Table.RemoveNode("a"), "afterwards");
        h.RunAll();
        Equal(1, h.Of("k").Length, "ran on the new owner");
    }

    /// <summary>A shard never belongs to a node that is gone, and no message is lost.</summary>
    private static void RemovingANodeWhileShardsMoveToItIsSafe()
    {
        using var h = new Host(NewFile());
        var c = h.Node("c", Counter);
        var (stop, told) = (false, 0);
        var carriers = Enumerable.Range(0, 2).Select(_ => Task.Run(() => {
            while (!Volatile.Read(ref stop)) for (var s = 0; s < 4; s++) h.Table.DispatchNext(s);
        })).ToArray();
        var mover = Task.Run(() => {
            for (var i = 0; !Volatile.Read(ref stop); i++) {
                var at = h.Table.Placement(i % 4);
                try { _ = i % 2 == 0 ? h.MoveAndWait(at.Shard, at.Owner == "c" ? "a" : "c", at.Epoch) : h.Table.TakeOver(at.Shard, at.Owner == "c" ? "a" : "c", at.Epoch); }
                catch (ArgumentException) { } // c is gone at the moment
            }
        });
        var removed = 0;
        try {
            for (var round = 0; round < 3000 && removed < 200; round++) {
                if (!h.Table.Nodes.Contains("c")) h.Table.AddNode(c);
                if (round % 10 == 0) h.Table.Tell("key-" + round % 7, "r" + told++, 1);
                if (h.Table.RemoveNode("c").Status != Durable.Ok) continue;
                removed++;
                for (var s = 0; s < 4; s++) Require(h.Table.Placement(s).Owner != "c", "a shard of a node that is gone");
            }
        }
        finally { Volatile.Write(ref stop, true); }
        Require(Task.WaitAll([.. carriers, mover], 60_000), "finished");
        h.RunAll();
        Equal(told, h.Out.Count, "every message ran once");
        Require(removed >= 20, $"removed while shards moved: {removed}");
    }

    /// <summary>A table with the target that atto-deploy talks to. An image's path is the key of <see cref="Images"/>.</summary>
    private sealed class Deployed : IDisposable
    {
        public readonly Host H;
        public readonly AttoDurableDeployTargetV1 Target;
        public readonly List<string> Closed = new();
        public readonly Dictionary<string, ActorCodeGenerationV1> Images = new() {
            ["same"] = Counter, ["v2"] = Counter_M2.Generation, ["one-way"] = Counter_M3.Generation };
        private int _opened;

        public Deployed(Host h)
        {
            H = h;
            Target = new(h.Table, h.Nodes.ToArray(), (path, _) => Task.FromResult(Images[path]),
                code => Enumerable.Range(0, 2).Select(_ => h.Node("new" + _opened++, code)).ToArray(), node => Closed.Add(node.Name));
        }

        public AttoDeployOutcomeV1 Do(AttoDeployChangeV1 change) => Target.Run(change, Target.State().Epoch);
        public object Load(string name) => Target.LoadAsync(name, "").GetAwaiter().GetResult();
        public AttoDeployOutcomeV1 Stage(string name) => Do(new AttoDeployChangeV1.Stage(Load(name)));
        public AttoDeployOutcomeV1 Traffic(int bps) => Do(new AttoDeployChangeV1.SetTraffic(bps));
        public int New() => Enumerable.Range(0, H.Table.ShardCount).Count(s => H.Table.Placement(s).Owner.StartsWith("new", StringComparison.Ordinal));
        /// <summary>Tick until nothing is left to do.</summary>
        public void Settle(long from = 0)
        {
            for (var i = 0; Target.Tick(from + i); i++) {
                Require(i < 2000, "settles: " + Target.Problem);
                Thread.Sleep(1);
            }
        }
        public void Dispose() => H.Dispose();
    }

    /// <summary>What an endpoint with a store does at the start of the next process.</summary>
    private static void ARestartContinuesOnThePromotedVersion()
    {
        var file = NewFile();
        string[] keys;
        using (var d = new Deployed(new Host(file, shards: 8))) {
            keys = AKeyPerShard(d.H);
            foreach (var key in keys) d.H.Table.Tell(key, "m1", 4);
            d.H.RunAll();
            Equal(AttoDeployRouteV1.Ok, d.Stage("v2").Status, "stage");
            d.Traffic(10_000);
            d.H.Table.Tell(keys[0], "m2", 2); // the others are still saved by the old version
            d.H.RunAll();
            Equal(AttoDeployRouteV1.Ok, d.Do(new AttoDeployChangeV1.Promote()).Status, "promote");
        }
        using (var d = new Deployed(new Host(file, shards: 8))) {
            var v2 = d.Load("v2");
            Require(d.Target.TryBegin(v2), "it starts on the promoted version");
            Equal(new(1, 0, v2, null, 8, 0, 0, 0, null), d.Target.State(), "which is the stable one");
            Equal(8, d.New(), "on every shard");
            foreach (var key in keys[1..]) d.H.Table.Tell(key, "m2", 2);
            d.H.RunAll();
            foreach (var key in keys[1..]) Equal("m2/0=6024", d.H.Of(key)[^1], "a state of the built-in version");
            foreach (var key in keys) d.H.Table.Tell(key, "m3", 1);
            d.H.RunAll();
            foreach (var key in keys) Equal("m3/0=7034", d.H.Of(key)[^1], "and of the promoted one");
            d.Settle();
            Require(d.Closed.SequenceEqual(["a", "b"]) && d.H.Table.Nodes.Count == 2, "the built-in version has left");
        }
        // In use already, and states that only the built-in version can read.
        using (var d = new Deployed(new Host(file, Counter_M2.Generation, shards: 8))) {
            Require(!d.Target.TryBegin(d.Load("one-way")), "the stored version would stop every actor");
            Equal(0, d.New(), "so the built-in one stays");
            d.H.Table.Tell(keys[0], "m4", 1);
            var again = d.Load("v2");
            Refused<InvalidOperationException>(() => d.Target.TryBegin(again), "the table is in use");
            Require(d.Target.Retire(again) && d.Closed.Count == 2, "its nodes are closed, its code can go");
            d.H.RunAll();
            Equal("m4/0=8044", d.H.Of(keys[0])[^1], "the built-in version goes on");
            Equal("a,b", string.Join(',', d.H.Table.Nodes.Order()), "alone");
        }
    }

    /// <summary>The first version cannot go to this one and back. That does not matter if nothing ran on it here.</summary>
    private static void ATableCanStartOnAVersionWithoutAWayBack()
    {
        var file = NewFile();
        using (var h = new Host(file)) {
            h.Table.Tell("k", "m1", 4);
            h.RunAll();
        }
        using (var h = new Host(file)) {
            AttoShardNodeV1 c = h.Node("c", Counter_M3.Generation), d = h.Node("d", Counter_M3.Generation);
            Refused<ArgumentException>(() => h.Table.AddNode(c), "no way back");
            Refused<ArgumentException>(() => h.Table.StartOn([c, h.Node("a", Counter_M3.Generation)]), "a name that is taken");
            Refused<ArgumentException>(() => h.Table.StartOn([c, h.Node("e", Counter)]), "two versions");
            Equal(2, h.Table.Nodes.Count, "without any effect");
            Require(h.Table.StartOn([c, d]), "it starts there");
            for (var shard = 0; shard < 4; shard++) Equal(shard % 2 == 0 ? "c" : "d", h.Table.Placement(shard).Owner, "owner of shard " + shard);
            h.Table.Tell("k", "m2", 1);
            h.RunAll();
            Equal(1, h.Of("k").Length, "the actor goes on");
            Equal(1L, h.Table.Stats("c").Converted + h.Table.Stats("d").Converted, "from a converted state");
            Require(!h.Table.StartOn([h.Node("f", Counter_M3.Generation)]), "the table is in use");
        }
    }

    private static void AnOperatorChangesTheVersionByHand()
    {
        using var d = new Deployed(new Host(NewFile(), shards: 8));
        var (h, target) = (d.H, d.Target);
        var keys = AKeyPerShard(h);
        foreach (var key in keys) h.Table.Tell(key, "m1", 4);
        h.RunAll();
        Equal(new(1, 0, null, null, 8, 0, 0, 0, null), target.State(), "at first");
        Equal(AttoDeployRouteV1.NoCandidate, d.Traffic(100).Status, "nothing is staged");
        Equal(AttoDeployRouteV1.NoCandidate, d.Do(new AttoDeployChangeV1.Promote()).Status, "nothing to promote");
        Equal(AttoDeployRouteV1.NoCandidate, d.Do(new AttoDeployChangeV1.Abort()).Status, "nothing to abort");

        var oneWay = d.Stage("one-way");
        Equal(AttoDeployRouteV1.Incompatible, oneWay.Status, "no way back");
        Require(oneWay.Reason!.Contains("which run different versions"), oneWay.Reason);
        Require(d.Closed.SequenceEqual(["new0", "new1"]), "its nodes are closed");

        var v2 = d.Load("v2");
        Equal(AttoDeployRouteV1.InvalidArgument, d.Do(new AttoDeployChangeV1.Stage(v2, Drain: AttoDeployDrainV1.Cancel)).Status, "no drain policy");
        Equal(new(AttoDeployRouteV1.Ok), d.Do(new AttoDeployChangeV1.Stage(v2)), "stage");
        Equal(AttoDeployRouteV1.Busy, d.Stage("v2").Status, "one at a time");
        Equal(new(1, 0, null, v2, 8, 0, 0, 0, null), target.State(), "staged, and the epoch stays");
        Equal(AttoDeployRouteV1.StaleEpoch, target.Run(new AttoDeployChangeV1.SetTraffic(100), 7).Status, "another epoch");
        Equal(new(AttoDeployRouteV1.Ok, 1), d.Traffic(1), "at least one shard");
        Equal(new(AttoDeployRouteV1.Ok, 3), d.Traffic(5000), "half");
        Equal(new(3, 5000, null, v2, 4, 4, 0, 0, null), target.State(), "half of the shards");
        Equal(4, d.New(), "have moved");
        foreach (var key in keys) h.Table.Tell(key, "m2", 2);
        h.RunAll();
        for (var shard = 0; shard < 8; shard++) Equal(shard < 4 ? "m2/0=6024" : "m2/0=6027", h.Of(keys[shard])[^1], "version of shard " + shard);
        Equal(AttoDeployRouteV1.Busy, d.Do(new AttoDeployChangeV1.Promote()).Status, "not all of them");
        Equal(AttoDeployRouteV1.Busy, d.Do(new AttoDeployChangeV1.Abort()).Status, "abort with traffic");

        // Back, and the image can be unloaded once what it saved is converted.
        Equal(new(AttoDeployRouteV1.Ok, 0, 4), d.Traffic(0), "rollback");
        Equal(0, d.New(), "at once");
        Equal(new(AttoDeployRouteV1.Ok), d.Do(new AttoDeployChangeV1.Abort()), "abort");
        Require(!target.Retire(v2), "its code is still needed");
        d.Settle();
        Require(target.Retire(v2), "and now it is not");
        Require(d.Closed.SequenceEqual(["new0", "new1", "new2", "new3"]), "closed: " + string.Join(' ', d.Closed));
        Equal(1, h.Table.Check(Counter).States.Count, "everything is the old version's again");
        foreach (var key in keys) h.Table.Tell(key, "m3", 1);
        h.RunAll();
        Equal("m3/0=7035", h.Of(keys[0])[^1], "went there and back");
        Equal("m3/0=7037", h.Of(keys[7])[^1], "never left");

        v2 = d.Load("v2");
        d.Do(new AttoDeployChangeV1.Stage(v2));
        d.Traffic(10_000);
        Equal(new(AttoDeployRouteV1.Ok), d.Do(new AttoDeployChangeV1.Promote()), "promote");
        d.Settle();
        Equal(new(target.State().Epoch, 0, v2, null, 8, 0, 0, 0, null), target.State(), "promoted");
        Require(d.Closed[^2..].SequenceEqual(["a", "b"]) && h.Table.Nodes.Count == 2, "the old nodes are gone");
        h.Table.Tell(keys[7], "m4", 1);
        h.RunAll();
        Equal(KeyOk, h.Table.KeyStatus(keys[7]).Reason, "goes on");
    }

    private const string KeyOk = "";

    /// <summary>The new version may have the cure. Until the end the message waits, as it could fail there too.</summary>
    private static void KeysThatStoppedOnTheOldVersionGoOnAfterAPromote()
    {
        foreach (var canary in (bool[])[false, true]) {
            using var d = new Deployed(new Host(NewFile(), shards: 8));
            var h = d.H;
            h.Store.BeforeCommit = true;
            h.Table.Tell("k", "m1", 4);
            h.RunAll();
            Equal(AttoDurableKeyStateV1.Stopped, h.Table.KeyStatus("k").State, "on the old version");
            d.Stage("v2");
            if (canary) d.Do(new AttoDeployChangeV1.StartCanary(new([10_000], 1, 60_000, 0, Held: false)));
            else d.Traffic(10_000);
            h.Table.Tell("other", "m1", 4);
            h.RunAll();
            Equal(AttoDurableKeyStateV1.Stopped, h.Table.KeyStatus("k").State, "while the new one is tried");
            if (canary) d.Target.Tick(Environment.TickCount64);
            else Equal(AttoDeployRouteV1.Ok, d.Do(new AttoDeployChangeV1.Promote()).Status, "promote");
            h.RunAll();
            Equal(h.Of("other").Single(), h.Of("k").Single(), "on the new version");
            Equal(0, d.Target.State().StableUnhealthy, "no stopped key is left");
        }
    }

    /// <summary>A version that would stop on something in storage is refused before it gets a shard.</summary>
    private static void AVersionThatWouldStopSavedActorsIsNotStaged()
    {
        using var d = new Deployed(new Host(NewFile(), shards: 4));
        d.H.Table.Tell("k", "m1", 4);
        d.Images["text"] = Counter with { StateDescriptor = Counter.StateDescriptor.Replace("total", "sum"),
            LayoutIdentity = ActorCodeRouteV1.LayoutIdentityOf(Counter.StateDescriptor.Replace("total", "sum"), Counter.Fields)! };
        var refused = d.Stage("text");
        Equal(AttoDeployRouteV1.Incompatible, refused.Status, "another schema");
        Require(refused.Reason!.StartsWith("1 saved actors would stop: ", StringComparison.Ordinal), refused.Reason);
        Equal(0, d.Closed.Count, "no node was made");
        d.Images["type"] = Counter with { StateDescriptor = Counter.StateDescriptor.Replace("|Counter|", "|Other|") };
        Equal(AttoDeployRouteV1.Incompatible, d.Stage("type").Status, "another actor");
        Equal(new(AttoDeployRouteV1.Ok), d.Stage("same"), "and then a good one");
    }

    private static void ABusyShardMovesLaterAndGoesBackAtOnce()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var hang = new StrongBoxBool { Value = true };
        using var d = new Deployed(new Host(NewFile(), Hanging(entered, release, hang), shards: 1));
        var h = d.H;
        h.Table.Tell("k", "m1", 1);
        var stuck = Task.Run(() => h.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running");
        var clock = Stopwatch.StartNew();
        d.Stage("same");
        Equal(AttoDeployRouteV1.Ok, d.Traffic(10_000).Status, "started");
        Require(clock.ElapsedMilliseconds < 5_000, "a carrier is not blocked: " + clock.Elapsed);
        Equal((0, 1), (d.New(), d.Target.State().CandidateUnhealthy), "not there yet");
        Equal(AttoDeployRouteV1.Busy, d.Do(new AttoDeployChangeV1.Promote()).Status, "not yet");
        h.Table.Tell("k", "next", 1);
        Volatile.Write(ref hang.Value, false);
        Require(d.Target.Tick(1), "has more to do");
        clock.Restart();
        release.Set();
        stuck.GetAwaiter().GetResult();
        var held = h.Table.DispatchNext(0).Status;
        // Otherwise a shard that always has a message might never move. It lasts a second.
        Require(held == Durable.Busy || clock.ElapsedMilliseconds > 900, "no message starts before the move");
        for (var i = 2; d.New() == 0; i++) { Require(i < 2000, "moves"); d.Target.Tick(i); Thread.Sleep(1); }
        Equal(AttoDeployRouteV1.Ok, d.Do(new AttoDeployChangeV1.Promote()).Status, "promote");
        d.Settle();
        Require(d.Closed.SequenceEqual(["a", "b"]), "old nodes closed");

        h.RunAll();

        // Now the new version hangs, and an operator takes it back.
        entered.Reset(); release.Reset(); Volatile.Write(ref hang.Value, true);
        d.Images["hangs"] = Hanging(entered, release, hang);
        d.Stage("hangs");
        d.Traffic(10_000);
        h.Table.Tell("k", "m2", 2);
        stuck = Task.Run(() => h.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running");
        Equal(new(AttoDeployRouteV1.Ok, 0, 1), d.Traffic(0), "back without waiting");
        h.RunAll();
        Require(h.Of("k").SequenceEqual(Replies(("m1", 1), ("next", 1), ("m2", 2))), string.Join(' ', h.Of("k")));
        Equal(AttoDeployRouteV1.Ok, d.Do(new AttoDeployChangeV1.Abort()).Status, "abort");
        Require(d.Target.Tick(1) && d.Closed.Count == 3, "the node that hangs stays: " + d.Closed.Count);
        release.Set();
        stuck.GetAwaiter().GetResult();
        d.Settle();
        Equal(4, d.Closed.Count, "until it has ended");
    }

    private static void TheProcessRunsACanary()
    {
        using var d = new Deployed(new Host(NewFile(), shards: 8));
        var (h, target) = (d.H, d.Target);
        var keys = AKeyPerShard(h);
        AttoDeployChangeV1 Start(bool held, long failures = 0) => new AttoDeployChangeV1.StartCanary(new([1000, 5000, 10_000], 1, 1_000_000, failures, held));
        void Round(string id) { foreach (var key in keys) h.Table.Tell(key, id, 4); h.RunAll(); }
        long Now() => Environment.TickCount64;

        Equal(AttoDeployRouteV1.NoCandidate, d.Do(Start(false)).Status, "nothing is staged");
        d.Stage("v2");
        Equal(AttoDeployRouteV1.InvalidArgument, d.Do(new AttoDeployChangeV1.StartCanary(new([5000], 1, 1, 0, false))).Status, "no last step");
        Equal(new(AttoDeployRouteV1.Ok, 1), d.Do(Start(held: true)), "start");
        Equal(AttoDeployRouteV1.Busy, d.Traffic(0).Status, "it has the say now");
        Require(target.Tick(Now()), "runs");
        var canary = target.State().Canary!;
        Equal(new(AttoDeployCanaryPhaseV1.Running, 1, 3, 0, 0, true, false), canary, "no message yet");
        Equal(AttoDeployRouteV1.Busy, d.Do(new AttoDeployChangeV1.ContinueCanary()).Status, "not passed");
        foreach (var (step, shards) in new[] { (1, 1), (2, 4), (3, 8) }) {
            Equal((step, shards, shards), (target.State().Canary!.Step, target.State().CandidateMembers, d.New()), "step");
            Round("m" + step);
            target.Tick(Now());
            target.Tick(Now());
            Require(target.State().Canary is { Waiting: true } waits && waits.Step == step, "waits for its controller: " + target.State().Canary);
            Equal(AttoDeployRouteV1.StaleEpoch, target.Run(new AttoDeployChangeV1.ContinueCanary(), 1).Status, "another step's epoch");
            Equal(AttoDeployRouteV1.Ok, d.Do(new AttoDeployChangeV1.ContinueCanary()).Status, "released");
            target.Tick(Now());
        }
        Equal(AttoDeployCanaryPhaseV1.Promoted, target.State().Canary!.Phase, "promoted");
        d.Settle();
        Require(d.Closed.SequenceEqual(["a", "b"]), "the old version left");

        // A version that crashes on every message.
        d.Images["bad"] = Counter_M2.Generation with { Dispatch = _ => throw new InvalidOperationException("bad version") };
        Equal(new(AttoDeployRouteV1.Ok), d.Stage("bad"), "stage the next");
        Equal(AttoDeployRouteV1.Ok, d.Do(Start(held: false)).Status, "start");
        target.Tick(Now());
        Round("m4");
        target.Tick(Now());
        Equal(AttoDeployCanaryPhaseV1.RolledBack, target.State().Canary!.Phase, "taken back");
        Equal((0, 0), (target.State().CandidateBps, target.State().StableUnhealthy), "no shard and no stopped key");
        h.RunAll();
        foreach (var key in keys) Equal(4, h.Of(key).Length, "every message ran: " + key);
        d.Settle();
        Equal(4, d.Closed.Count, "the bad version left");

        d.Stage("same");
        d.Do(Start(held: false));
        Equal(AttoDeployRouteV1.Ok, d.Do(new AttoDeployChangeV1.CancelCanary()).Status, "cancelled by an operator");
        Equal(AttoDeployRouteV1.NoCandidate, d.Do(new AttoDeployChangeV1.CancelCanary()).Status, "over");
        d.Settle();
    }

    /// <summary>A full disk, or a saved state that cannot go back, keeps the old code and not the process from working.</summary>
    private static void CodeThatCannotLeaveIsTriedAgain()
    {
        using var d = new Deployed(new Host(NewFile(), shards: 1));
        var h = d.H;
        h.Table.Tell("k", "m1", 4);
        h.RunAll();
        d.Stage("v2");
        d.Traffic(10_000);
        h.Table.Tell("k", "m2", 4);
        h.RunAll();
        d.Traffic(0);
        d.Do(new AttoDeployChangeV1.Abort());
        h.Store.BeforeCommit = true; // the conversion fails, which stops the key
        for (var i = 0; i < 20; i++) Require(d.Target.Tick(i), "not finished");
        Equal("1 saved actors still need its downgrade block", d.Target.Problem, "why");
        Equal(1, d.Target.State().StableUnhealthy, "an operator sees it");
        h.Table.Resume("k", Resume.Retry);
        h.Table.Tell("k", "m3", 1);
        Require(d.Target.Tick(1_000) && d.Target.Problem is not null, "waits");
        h.RunAll();
        d.Settle(40_000);
        Equal((2, null), (d.Closed.Count, d.Target.Problem), "left");

        // An operator takes a version back on which a key has stopped.
        d.Images["bad"] = Counter with { Dispatch = _ => throw new InvalidOperationException("bad version") };
        d.Stage("bad");
        d.Traffic(10_000);
        h.Table.Tell("k", "m4", 1);
        Equal(Durable.Stopped, h.RunAll().Status, "stopped on the new version");
        Equal(1, d.Target.State().CandidateUnhealthy, "an operator sees it");
        d.Traffic(0);
        h.RunAll();
        Equal(4, h.Of("k").Length, "runs on the old one");
        d.Do(new AttoDeployChangeV1.Abort());
        d.Settle();
        d.Stage("v2");
        d.Do(new AttoDeployChangeV1.Abort());
        h.Store.Reading = true;
        Require(d.Target.Tick(1) && d.Target.Tick(30_000), "a storage failure does not end the ticks");
        Equal("cannot read", d.Target.Problem, "why");
        d.Settle(40_000);
        Equal(6, d.Closed.Count, "left later");
    }

    private static AttoDurableCanaryPolicyV1 Policy(long minSaved, Func<bool>? healthy = null) => new([1000, 5000, 10_000], minSaved, 10, 0, healthy);

    private static int ShardsOn(Host h, string node) => Enumerable.Range(0, 8).Count(s => h.Table.Placement(s).Owner == node);

    private static string[] AKeyPerShard(Host h) => Enumerable.Range(0, 8).Select(shard =>
        Enumerable.Range(0, 10_000).Select(i => "k" + i).First(key => h.Table.ShardOf(key) == shard)).ToArray();

    private static void AGoodVersionIsRolledOutInSteps()
    {
        using var h = new Host(NewFile(), codeOfB: Counter_M2.Generation, shards: 8);
        var keys = AKeyPerShard(h);
        foreach (var key in keys) h.Table.Tell(key, "m1", 4);
        h.RunAll();
        var canary = new AttoDurableCanaryV1(h.Table, ["b"], Policy(1), 100);
        Refused<ArgumentException>(() => new AttoDurableCanaryV1(h.Table, ["a"], Policy(1), 100), "the old version as the new one");
        Refused<ArgumentException>(() => new AttoDurableCanaryV1(h.Table, ["b"], new([1000], 1, 1, 0), 100), "steps without an end");
        foreach (var (step, shards, key) in new[] { (0, 1, 0), (1, 4, 3), (2, 8, 7) }) {
            Equal(new(AttoCanaryPhaseV1.Running, step, shards, 0, 0, ""), canary.Tick(101 + step), "waits for messages");
            Equal(shards, ShardsOn(h, "b"), "shards in step " + step);
            h.Table.Tell(keys[key], "s" + step, 2); // only a shard of this step has it
            h.RunAll();
            canary.Tick(101 + step);
        }
        Equal(AttoCanaryPhaseV1.Promoted, canary.Tick(104).Phase, "promoted");
        Equal(AttoCanaryPhaseV1.Promoted, canary.Cancel().Phase, "too late to cancel");
        Equal(8, ShardsOn(h, "b"), "all");
        Require(h.Of(keys[7]).SequenceEqual(["m1/0=4017", "s2/0=6024"]), string.Join(' ', h.Of(keys[7])));
        Equal(new(3, 0, 3), h.Table.Stats("b"), "what it did");
    }

    private static void AFailingVersionIsTakenBackAndItsMessagesRunOnTheOldOne()
    {
        static ActorCodeGenerationV1 CrashesOn(long mail, string image) => Counter with { ImageId = image,
            Dispatch = scope => scope.Mail == mail ? throw new DivideByZeroException() : Counter.Dispatch(scope) };
        using var h = new Host(NewFile(), CrashesOn(13, "old"), codeOfB: CrashesOn(7, "new"), shards: 8);
        var keys = AKeyPerShard(h);
        h.Table.Tell(keys[5], "poison", 13); // stopped by the old version: not the new one's fault, and not retried
        h.RunAll();
        var canary = new AttoDurableCanaryV1(h.Table, ["b"], Policy(1000), 1);
        foreach (var key in keys) h.Table.Tell(key, "m1", 1);
        h.RunAll();
        Equal(AttoCanaryPhaseV1.Running, canary.Tick(2).Phase, "good so far");
        h.Table.Tell(keys[0], "m2", 7);
        h.Table.Tell(keys[0], "m3", 1);
        h.RunAll();
        Equal(Key.Stopped, h.Table.KeyStatus(keys[0]).State, "stopped");
        var report = canary.Tick(3);
        Equal(new(AttoCanaryPhaseV1.RolledBack, 0, 0, 1, 1, "1 failures"), report, "taken back");
        Equal(8, ShardsOn(h, "a"), "all on the old version");
        h.RunAll();
        Require(h.Of(keys[0]).SequenceEqual(Replies(("m1", 1), ("m2", 7), ("m3", 1))), string.Join(' ', h.Of(keys[0])));
        Equal(Key.Stopped, h.Table.KeyStatus(keys[5]).State, "still stopped");
        Equal(1L, h.Table.Stats("a").Stopped, "and not tried again");
    }

    private static void AVersionThatHangsOrShowsNoHealthIsTakenBack()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var hangs = Hanging(entered, release, new() { Value = true }) with { ImageId = "hangs" };
        using var h = new Host(NewFile(), codeOfB: hangs, shards: 8, deadline: TimeSpan.FromMilliseconds(20));
        var keys = AKeyPerShard(h);
        var canary = new AttoDurableCanaryV1(h.Table, ["b"], Policy(2), 1);
        h.Table.Tell(keys[0], "m1", 7);
        var stuck = Task.Run(() => h.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running");
        Equal(AttoCanaryPhaseV1.Running, canary.Tick(10).Phase, "waits");
        Equal("step 0 took too long", canary.Tick(11).Reason, "too long");
        h.RunAll();
        Require(h.Of(keys[0]).SequenceEqual(Replies(("m1", 7))), "its message ran on the old version");

        var unhealthy = new AttoDurableCanaryV1(h.Table, ["b"], Policy(1, () => throw new IOException("no answer")), 1);
        Equal("1 failures", unhealthy.Tick(2).Reason, "no health");
        Equal(8, ShardsOn(h, "a"), "all on the old version");
        release.Set();
        Equal(Durable.StaleEpoch, stuck.GetAwaiter().GetResult().Status, "the late turn is void");

        // The old version is busy, so the shard never gets to the new one.
        entered.Reset();
        release.Reset();
        using var busy = new Host(NewFile(), Hanging(entered, release, new() { Value = true }), codeOfB: Counter with { ImageId = "new" },
            shards: 8, deadline: TimeSpan.FromMilliseconds(20));
        busy.Table.Tell(keys[0], "m1", 1);
        var slow = Task.Run(() => busy.Table.DispatchNext(0));
        Require(entered.Wait(30_000), "running on the old version");
        var waits = new AttoDurableCanaryV1(busy.Table, ["b"], Policy(1), 1);
        Equal(new(AttoCanaryPhaseV1.Running, 0, 0, 0, 0, ""), waits.Tick(2), "no shard yet");
        Equal("step 0 took too long", waits.Tick(11).Reason, "never got there");
        release.Set();
        Equal(new(Durable.Ok, keys[0]), slow.GetAwaiter().GetResult(), "the old version was left alone");
    }

    private static void KeysWithoutMessagesAreConverted()
    {
        static (int, string) ConvertAll(Host h)
        {
            var (converted, stopped) = (0, new List<string>());
            string? after = null;
            do {
                var step = h.Table.ConvertIdle(after, 2);
                converted += step.Converted;
                stopped.AddRange(step.Stopped);
                after = step.Last;
            } while (after is not null);
            return (converted, string.Join(' ', stopped));
        }
        var file = NewFile();
        var (v1, v2) = (Counter, Counter_M2.Generation);
        using (var h = new Host(file)) {
            for (var i = 0; i < 5; i++) h.Table.Tell("k" + i, "m1", 4);
            h.Table.Tell("unlucky", "m1", 13);
            h.RunAll();
            Equal((0, ""), ConvertAll(h), "all of this version");
        }
        using (var h = new Host(file, v2)) {
            h.Store.BeforeCommit = true;
            var failed = h.Table.ConvertIdle(null, 1);
            Require(failed is { Last: "k0", Converted: 0, Stopped: ["k0"] }, failed.ToString());
            Equal(0, h.Actors(), "the actor is retired");
            h.Table.Resume("k0", Resume.Retry);
            h.Table.Tell("k3", "m2", 2); // stored, not run: converted first, then run
            h.Table.Tell("k4", "m2", 2);
            while (h.Of("k4").Length == 0) h.Table.DispatchNext(h.Table.ShardOf("k4")); // converted by its message
            var before = h.Of("k3").Length; // it may share the shard
            Equal((5 - before, ""), ConvertAll(h), "the others");
            Equal((0, ""), ConvertAll(h), "nothing left");
            Equal(Key.Idle, h.Table.KeyStatus("k1").State, "idle");
            h.Table.Tell("k1", "m2", 2);
            h.RunAll();
            foreach (var key in new[] { "k1", "k3", "k4" }) Require(h.Of(key).SequenceEqual(["m2/0=6024"]), key + ": " + string.Join(' ', h.Of(key)));
        }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            var all = AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Counter", v2);
            Require(all is { States: [{ Actors: 6 }] }, "one version left");
        }
        Run(file, v1, v2, "k2", 2, "m2/0=6025", 2);

        file = NewFile();
        Run(file, v1, "fine", 1, "m1/0=4017", 4);
        Run(file, v1, "unlucky", 1, "m1/0=13017", 13);
        using (var h = new Host(file, Counter_M3.Generation)) { // its block divides by total - 13
            Equal((1, "unlucky"), ConvertAll(h), "one cannot be converted");
            Require(h.Table.KeyStatus("unlucky").Reason.Contains("the migration block failed"), h.Table.KeyStatus("unlucky").Reason);
            Equal((0, "unlucky"), ConvertAll(h), "still not");
            Equal(0, h.Actors(), "none left behind");
        }
        Run(file, v1, "unlucky", 2, "m2/0=14027", 1); // its data did not change
    }

    private static void AVersionIsCheckedAgainstStorageBeforeItRuns()
    {
        var file = NewFile();
        var (v1, v2) = (Counter, Counter_M2.Generation);
        AttoDurableUpgradeCheckV1 Check(ActorCodeGenerationV1 version, ActorCodeGenerationV1? newer = null)
        {
            using var store = new AttoSqliteActorStoreV1(file);
            return AttoDurableKeyedActorsV1.Check(store, "tenant", "test", "Counter", version, newer);
        }
        Require(Check(v1) is { Ok: true, States: [], Messages: [] }, "nothing stored");
        var noBlocks = v2 with { UpgradesFrom = null };
        var noMail = OtherMail(v1);
        using (var h = new Host(file)) {
            foreach (var key in new[] { "a", "b", "c" }) h.Table.Tell(key, "m1", 1);
            h.RunAll();
            h.Table.Tell("c", "m2", 0);
            h.Table.Tell("c", "m3", -3);

            // The old version is still running while the new ones are checked.
            var good = Check(v2);
            Require(good is { Ok: true, States: [{ Actors: 3 }], Messages: [{ Type: "int", Messages: 2 }] }, good.ToString());
            Require(good.States[0].Descriptor.Contains("|1:count:int:"), good.States[0].Descriptor);
            var noWay = Check(noBlocks);
            Require(!noWay.Ok && noWay.States[0].Problem!.Contains("removed field total, removed field scratch"), noWay.States[0].Problem ?? "no problem");
            var silent = Check(noMail);
            Require(!silent.Ok && silent.States[0].Problem is null && silent.Messages[0].Problem!.Contains("carries a value"), silent.ToString());

            h.Table.Tell("a", "m2", 2);
            h.RunAll();
            Require(h.Of("a").SequenceEqual(Replies(("m1", 1), ("m2", 2))), "the check took nothing over");
        }
        Run(file, v2, "b", 2, "m2/0=3021", 2); // sum 3, count 2, average 1 / 1
        var back = Check(v1);
        Equal(2, back.States.Count, "two versions");
        Equal(1L, back.States.Single(s => s.Problem is not null).Actors, "one cannot go back");
        Require(Check(v1, v2).Ok, "unless the later version's block is given");

        using (var store = new AttoSqliteActorStoreV1(file)) {
            AttoDurableAddressV1 a = new("tenant", "test", "Counter", "a");
            store.Enqueue(a, new("m3", "Shello"u8.ToArray()));
            store.Bootstrap(a with { Key = "damaged" }, "state:unknown", [1, 2, 3]);
        }
        var odd = Check(v1, v2);
        Equal("String", odd.Messages.Single(m => m.Problem is not null).Type, "a Java message");
        Equal("", odd.States.Single(s => s.Problem is not null).Descriptor, "damaged state");
    }

    private static void AMessageWithAValueIsNotRunWithoutIt()
    {
        var file = NewFile();
        using (var h = new Host(file)) { h.Table.Tell("k", "m1", 5); }
        var noMail = OtherMail(Counter);
        using (var h = new Host(file, noMail)) {
            h.Table.Resume("k", Resume.Retry);
            Require(h.RunAll().Failure?.Message.Contains("carries a value") == true, "stopped");
        }
        Run(file, Counter, "k", 2, "m1/0=5017");
    }

    /// <summary>
    /// What Java's AttoDurableKeyedActorsV1 stored for v1.atto after the messages
    /// 6 and -7 (atto-source.java 64cc6994). The same messages must store the same
    /// here, and this table must continue from Java's bytes.
    /// </summary>
    private static void SavedStateIsTheSameAsJavas()
    {
        const string schema = "state:990eb764f3ae2e6c4594bc3d46d62fb23f21a743645bd55abc2f3d6118515009";
        var state = Convert.FromHexString("4154544F41533031000000030005746F74616C01FFFFFFFFFFFFFFFF0005636F756E7401"
            + "0000000000000002000773637261746368010000000000000007");
        AttoDurableAddressV1 At(string key) => new("tenant", "test", "Counter", key);
        var file = NewFile();
        using (var h = new Host(file)) { h.Table.Tell("k", "m1", 6); h.Table.Tell("k", "m2", -7); h.RunAll(); }
        using (var store = new AttoSqliteActorStoreV1(file)) {
            var saved = store.Activate(At("k"));
            Equal((schema, 2L, 2L), (saved.Snapshot.Schema, saved.Snapshot.Version, saved.Epoch), "schema, version, epoch");
            Require(saved.Snapshot.State.SequenceEqual(state), "state " + Convert.ToHexString(saved.Snapshot.State));
            Require(store.Bootstrap(At("j"), schema, state) && !store.Bootstrap(At("j"), schema, []), "first state stands");
            store.Enqueue(At("j"), new("m3", Convert.FromHexString("490000000000000003")));
            Refused<InvalidOperationException>(() => store.Commit(At("k"), 1, "m3", saved.Snapshot, []), "an old epoch");
        }
        using (var h = new Host(file)) {
            h.Table.Resume("j", Resume.Retry);
            h.RunAll();
            Require(h.Of("j").SequenceEqual(["m3/0=2037"]), string.Join(' ', h.Of("j"))); // total 2, count 3
        }
    }

    /// <summary>
    /// Senders, two carriers and a mover race over one file. Every reply arrives once, in order.
    /// The senders go on until the shards have moved often enough, so a slow mover has time for it.
    /// </summary>
    private static void NothingIsLostRepeatedOrReorderedWhileShardsMove()
    {
        using var h = new Host(NewFile());
        var keys = Enumerable.Range(0, 8).Select(i => "key-" + i).ToArray();
        const int each = 12, enoughMoves = 11;
        var (sending, moves, accepted) = (2, 0, 0);
        var sent = new int[keys.Length];
        var clock = Stopwatch.StartNew();
        int Unanswered() { lock (h.Out) return Volatile.Read(ref accepted) - h.Out.Count; }
        bool MoreMoves() => Volatile.Read(ref moves) < enoughMoves && clock.Elapsed < TimeSpan.FromSeconds(40);
        var senders = Enumerable.Range(0, 2).Select(half => Task.Run(() => {
            for (var n = 1; n <= each || MoreMoves(); n++) {
                // Enough to keep the actors busy, and not more than they can answer.
                while (n > each && Unanswered() > 2 * keys.Length && MoreMoves()) Thread.Sleep(1);
                for (var k = half; k < keys.Length; k += 2) {
                    Equal(Durable.Ok, h.Table.Tell(keys[k], "m" + n, n), "accepted");
                    sent[k] = n; // each key has a single sender, read only after the join
                    Interlocked.Increment(ref accepted);
                }
            }
            Interlocked.Decrement(ref sending);
        })).ToArray();
        bool Done() => Volatile.Read(ref sending) == 0 && Unanswered() <= 0
            || clock.Elapsed > TimeSpan.FromSeconds(60) || senders.Any(sender => sender.IsFaulted);
        var carriers = Enumerable.Range(0, 2).Select(_ => Task.Run(() => {
            while (!Done()) for (var s = 0; s < 4; s++) h.Table.DispatchNext(s);
        })).ToArray();
        for (var i = 0; !Done(); i++) {
            var epoch = h.Table.Placement(i % 4).Epoch;
            var move = i % 3 == 0 ? h.Table.TakeOver(i % 4, h.Other(i % 4), epoch) : h.MoveAndWait(i % 4, h.Other(i % 4), epoch);
            if (move.Status == Durable.Ok) Interlocked.Increment(ref moves);
            Thread.Sleep(1);
        }
        Require(Task.WaitAll([.. senders, .. carriers], 60_000), "finished");
        for (var k = 0; k < keys.Length; k++) {
            var expected = Replies(Enumerable.Range(1, sent[k]).Select(n => ("m" + n, (long)n)).ToArray());
            Require(sent[k] >= each && h.Of(keys[k]).SequenceEqual(expected), $"{keys[k]}, {sent[k]} sent: {string.Join(' ', h.Of(keys[k]))}");
        }
        Require(moves >= enoughMoves, $"shards moved while busy: {moves}");
        for (var s = 0; s < 4; s++) h.Table.DispatchNext(s);
        Require(h.Actors() <= keys.Length, "no actor left behind: " + h.Actors());
    }

    /// <summary>
    /// Processes that start together all find a new file, and one of them prepares it. Connections
    /// lock each other out in the same way, so threads show it too.
    /// </summary>
    private static void ANewFileIsOpenedTogether()
    {
        for (var round = 0; round < 40; round++) {
            var file = NewFile();
            var failures = new ConcurrentQueue<string>();
            using var ready = new Barrier(6);
            var owners = Enumerable.Range(0, 6).Select(_ => new Thread(() => {
                ready.SignalAndWait();
                try { using var store = new AttoSqliteActorStoreV1(file); }
                catch (InvalidOperationException failure) { failures.Enqueue(failure.Message); }
            })).ToList();
            owners.ForEach(owner => owner.Start());
            owners.ForEach(owner => owner.Join());
            Equal("", string.Join("; ", failures), "every owner opens the new file");
        }
    }

    /// <summary>
    /// The owning process is killed at random moments. Afterwards every message
    /// was applied once, in order: the replies, without repeats, are the model's.
    /// Restarts go through the old version, both at once and the new one, and
    /// shards move all the time, so some kills hit a conversion.
    /// </summary>
    private static void KilledAtRandomMomentsNoMessageIsLostOrAppliedTwice(int kills, int seed)
    {
        const int messages = 300;
        var (random, killed, lives) = (new Random(seed), 0, 0);
        // A fast machine finishes the messages before the last kill. It then starts again with a new file.
        for (; killed < kills; lives++) OneLife();

        void OneLife() {
            var (file, log) = (NewFile(), Path.Combine(_folder, $"replies{lives}.log"));
            for (var run = 0; ; run++) {
                Require(run < kills + 1, "the child finishes, seed " + seed);
                var start = new ProcessStartInfo(Environment.ProcessPath!) { RedirectStandardOutput = true };
                foreach (var argument in new[] { ChildFlag, file, log, messages.ToString(), new[] { "old", "both", "new", "both" }[run % 4] }) start.ArgumentList.Add(argument);
                using var child = Process.Start(start)!;
                if (killed < kills) {
                    Equal("ready", child.StandardOutput.ReadLine(), "child starts");
                    if (!child.WaitForExit(random.Next(5, 60))) { child.Kill(); killed++; } // SIGKILL
                }
                Require(child.WaitForExit(120_000), "child ends");
                if (child.ExitCode == 0) break;
                Equal(137, child.ExitCode, "killed, not failed");
            }
            var model = Replies(Enumerable.Range(1, messages).Select(n => ("m" + n, (long)n)).ToArray());
            // A kill can cut a line short; the reply is then delivered again in full.
            var seen = File.ReadAllLines(log).Where(line => line.EndsWith(';')).Select(line => line[..^1]).ToArray();
            foreach (var key in new[] { "x", "y" }) {
                var replies = seen.Where(line => line.StartsWith(key + " ")).Select(line => line[2..]).ToArray();
                Require(replies.Distinct().SequenceEqual(model), $"{key} after {killed} kills, seed {seed}");
            }
        }
    }

    /// <summary>The process that gets killed.</summary>
    public static void Child(string file, string log, int messages, string versions)
    {
        // Both versions answer with what they share, so that the replies do not depend on the kills.
        static ActorCodeGenerationV1 Plain(ActorCodeGenerationV1 code, int total, int count) => code with {
            Dispatch = scope => {
                scope.WriteInt64(total, scope.ReadInt64(total) + scope.Mail);
                scope.WriteInt64(count, scope.ReadInt64(count) + 1);
                return scope.ReadInt64(total) * 1000 + scope.ReadInt64(count) * 10 + 7;
            }
        };
        var later = Plain(Counter_M2.Generation, 1, 2);
        using var writer = new StreamWriter(new FileStream(log, FileMode.Append, FileAccess.Write, FileShare.Read)) { AutoFlush = true };
        writer.Write("\n");
        var earlier = Plain(Counter, 0, 1);
        using var h = new Host(file, versions == "new" ? later : earlier, newer: later, codeOfB: versions == "old" ? earlier : later);
        h.OnOutput = (key, id) => writer.Write($"{key} {h.Out[^1].Output};\n");
        Console.WriteLine("ready");
        if (versions == "new") h.Table.ConvertIdle(null, 8);
        foreach (var key in new[] { "x", "y" }) h.Table.Resume(key, Resume.Retry);
        for (var n = 1; n <= messages; n++) {
            foreach (var key in new[] { "x", "y" }) h.Table.Tell(key, "m" + n, n);
            if (n % 3 != 0) continue;
            h.RunAll();
            h.Table.Move(n % 4, h.Other(n % 4), h.Table.Placement(n % 4).Epoch);
        }
        h.RunAll();
    }

    /// <param name="kills">Needs <see cref="Child"/> to be reachable from the program's arguments, so 0 elsewhere.</param>
    public static void Run(int kills = 0, int seed = 0)
    {
        _folder = Directory.CreateTempSubdirectory("atto-durable-").FullName;
        try {
            ShardClaimFencesBeforeActivation();
            ANewFileIsOpenedTogether();
            StateAndUnreadMessagesSurviveARestart();
            TheReportShowsWhatWaitsAndWhatStopped();
            AMoveKeepsStateAndOrder();
            ATakeoverRunsTheUnfinishedMessageAgain();
            AReplacedProcessCannotSaveOrSend();
            ACrashStopsOnlyItsKey();
            FailuresAroundTheCommitNeitherLoseNorRepeatAMessage();
            TheSinkMaySendAndTakeOver();
            StateOfAnotherSchemaIsRefusedAndKept();
            AnUpgradeBlockConvertsSavedStateAndADowngradeBlockGoesBack();
            AFailedConversionStopsTheKeyAndChangesNothing();
            AFailureDuringTheConversionIsNotHalfDone();
            AVersionIsCheckedAgainstStorageBeforeItRuns();
            AMessageWithAValueIsNotRunWithoutIt();
            AVersionIsTriedOnOneShardAndTakenBack();
            ARunningTableGetsANewVersionAndForgetsTheOldOne();
            AVersionStaysWhileSavedActorsNeedItsDowngradeBlock();
            ANodeStaysWhileAMessageRunsOnIt();
            RemovingANodeWhileShardsMoveToItIsSafe();
            AnOperatorChangesTheVersionByHand();
            ARestartContinuesOnThePromotedVersion();
            ATableCanStartOnAVersionWithoutAWayBack();
            AVersionThatWouldStopSavedActorsIsNotStaged();
            ABusyShardMovesLaterAndGoesBackAtOnce();
            TheProcessRunsACanary();
            KeysThatStoppedOnTheOldVersionGoOnAfterAPromote();
            CodeThatCannotLeaveIsTriedAgain();
            KeysWithoutMessagesAreConverted();
            AGoodVersionIsRolledOutInSteps();
            AFailingVersionIsTakenBackAndItsMessagesRunOnTheOldOne();
            AVersionThatHangsOrShowsNoHealthIsTakenBack();
            SavedStateIsTheSameAsJavas();
            NothingIsLostRepeatedOrReorderedWhileShardsMove();
            if (kills > 0) KilledAtRandomMomentsNoMessageIsLostOrAppliedTwice(kills, seed);
        }
        finally { Directory.Delete(_folder, recursive: true); }
        Console.WriteLine($"PASS AttoDurableKeyedActorsChecks kills={kills}");
    }
}

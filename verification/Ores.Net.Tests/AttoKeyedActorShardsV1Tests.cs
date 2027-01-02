using System.Text;
using System.Text.Json;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using static AttoActorCohortV1Tests;
using Key = Ores.Net.Runtime.Deploy.AttoShardKeyStateV1;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;
using Shard = Ores.Net.Runtime.Deploy.AttoShardStatusV1;

/// <summary>
/// One actor per key over movable shards: the scenarios of Java's
/// AttoKeyedActorShardsGuestTest. Handlers are hand-written, not compiled .atto.
/// </summary>
internal static class AttoKeyedActorShardsV1Tests
{
    private const string Type = "Counter";

    private static void Require(bool condition, string label) => AttoActorCohortV1Tests.Require(condition, label);
    private static void Equal<T>(T expected, T actual, string label) => AttoActorCohortV1Tests.Equal(expected, actual, label);

    private sealed class Cluster : IDisposable
    {
        public readonly List<(string Key, long Epoch, long Value)> Out = new();
        public readonly Dictionary<string, (OresVmHost Host, OresVmHost.IsolateHandle Isolate)> Nodes = new();
        public readonly AttoKeyedActorShardsV1 Table;

        public Cluster(ActorCodeGenerationV1 code, int shards = 8, int parked = 64, int actorsPerNode = 256,
            int smallNode = 0, TimeSpan? deadline = null, Action<string, long, long>? sink = null)
        {
            var nodes = new List<AttoShardNodeV1>();
            foreach (var name in new[] { "a", "b", "c" }) {
                var host = new OresVmHost(maxTenants: 1);
                var isolate = host.CreateIsolate(name, maxActors: name == "c" && smallNode > 0 ? smallNode : actorsPerNode);
                host.Start(isolate);
                Nodes.Add(name, (host, isolate));
                nodes.Add(new(name, host, host.CreateTrustedScheduler(), isolate, code, FirstActorId: 100));
            }
            Table = new(Domain, Type, shards, parked, nodes,
                sink ?? ((key, epoch, value) => { lock (Out) Out.Add((key, epoch, value)); }), deadline);
        }

        public const string Domain = "shards";

        public void Run(int shard) { while (Table.DispatchNext(shard).Status is Shard.Ok or Shard.KeyUnavailable) { } }

        public long[] Values(string key) { lock (Out) return Out.Where(o => o.Key == key).Select(o => o.Value).ToArray(); }

        public AttoShardMoveV1 Move(int shard, string to) => Table.Move(shard, to, Table.Placement(shard).Epoch);

        public string OtherThanOwner(int shard) => Table.Placement(shard).Owner == "a" ? "b" : "a";

        /// <summary>Keys of one shard.</summary>
        public string[] KeysIn(int shard, int count) =>
            Enumerable.Range(0, 100_000).Select(i => "key-" + i).Where(k => Table.ShardOf(k) == shard).Take(count).ToArray();

        /// <summary>Actors registered anywhere; every one not in a table entry is a leak.</summary>
        public int Actors() => Nodes.Values.Sum(node => node.Host.ActorsForTest(node.Isolate).Length);

        public void Dispose() => Table.Dispose();
    }

    private static void Refused<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { return; }
        throw new Exception("keyed shards: not refused: " + label);
    }

    private static void KeysAndShardsMatchTheSharedContract()
    {
        // Addresses and shards printed by Java's VirtualActorAddressV1 and TheatreShardIndexV1.
        foreach (var (domain, type, key, address, of64, of65536) in new[] {
            ("tenant-a", "7:defaultCart", "42", "atto-va1.dGVuYW50LWE.NzpkZWZhdWx0Q2FydA.NDI", 60, 47100),
            ("shards", Type, "key-0", "atto-va1.c2hhcmRz.Q291bnRlcg.a2V5LTA", 37, 64101),
            ("shards", Type, "key-1", "atto-va1.c2hhcmRz.Q291bnRlcg.a2V5LTE", 50, 52146),
            ("shards", Type, "caf\u00e9", "atto-va1.c2hhcmRz.Q291bnRlcg.Y2Fmw6k", 11, 38411),
            ("shards", Type, "\ud83d\ude80 launch", "atto-va1.c2hhcmRz.Q291bnRlcg.8J-agCBsYXVuY2g", 29, 8029),
            ("shards", Type, "\u00a0", "atto-va1.c2hhcmRz.Q291bnRlcg.wqA", 22, 35926),
            ("d", "T", new string('x', 256), "atto-va1.ZA.VA." + Convert.ToBase64String(Encoding.ASCII.GetBytes(new string('x', 256))).TrimEnd('='), 31, 43807),
        }) {
            Equal(address, AttoVirtualActorAddressV1.Encode(domain, type, key), key);
            Equal(of64, AttoVirtualActorAddressV1.ShardOf(address, 64), key + " of 64");
            Equal(of65536, AttoVirtualActorAddressV1.ShardOf(address, 65536), key + " of 65536");
        }
        foreach (var key in new[] { "", " ", "\u2003", "e\u0301", "\ud83d", "a\nb", new string('x', 257), new string('\u00e9', 129) })
            Refused<ArgumentException>(() => AttoVirtualActorAddressV1.Encode("d", "T", key), "key " + key.Length);

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(dir!.FullName, "contracts", "v1", "actor-shard", "shard-index-vectors-v1.json"))) dir = dir.Parent;
        using var shared = JsonDocument.Parse(File.ReadAllText(
            Path.Combine(dir.FullName, "contracts", "v1", "actor-shard", "shard-index-vectors-v1.json")));
        var counts = shared.RootElement.GetProperty("counts").EnumerateArray().Select(c => c.GetInt32()).ToArray();
        var cases = 0;
        foreach (var vector in shared.RootElement.GetProperty("vectors").EnumerateArray()) {
            var digest = Convert.FromHexString(vector.GetProperty("sha256").GetString()!);
            for (var i = 0; i < counts.Length; i++, cases++)
                Equal(vector.GetProperty("indices")[i].GetInt32(), AttoVirtualActorAddressV1.ShardIndex(digest, counts[i]), "vector");
        }
        Equal(156, cases, "shared vectors");
    }

    private static void ActorsKeepTheirStateWhenTheirShardMoves()
    {
        using var c = new Cluster(V1);
        var keys = Enumerable.Range(0, 60).Select(i => "key-" + i).ToArray();
        for (var round = 0; round < 3; round++) foreach (var key in keys) Equal(Shard.Ok, c.Table.Tell(key), key);
        for (var shard = 0; shard < 8; shard++) c.Run(shard);
        var moving = c.Table.ShardOf(keys[0]);
        var inShard = keys.Count(k => c.Table.ShardOf(k) == moving);
        var target = c.OtherThanOwner(moving);
        Equal(new(Shard.Ok, 2, inShard, ""), c.Move(moving, target), "move");
        Equal(new(moving, target, 2, false), c.Table.Placement(moving), "placement");
        Equal(new(Shard.Ok, 2, inShard, "already there"), c.Move(moving, target), "same owner");
        foreach (var key in keys) c.Table.Tell(key);
        for (var shard = 0; shard < 8; shard++) c.Run(shard);
        foreach (var key in keys) {
            Require(c.Values(key).SequenceEqual([1, 2, 3, 4]), key + " counts on");
            Equal(c.Table.ShardOf(key) == moving ? 2L : 1L, c.Out.Last(o => o.Key == key).Epoch, key + " epoch");
        }
        Equal(keys.Length, c.Actors(), "one actor per key, none left behind");
        Equal(0L, c.Table.StaleOutputs + c.Table.Undeliverable, "nothing discarded");
    }

    /// <summary>Two fields, negative and extreme values, and a bool: every state word survives.</summary>
    private static void EveryFieldMovesExactly()
    {
        var code = Code("wide", scope => {
            var next = scope.ReadInt64(0) + 1;
            scope.WriteInt64(0, next);
            scope.WriteInt64(1, next % 2 == 0 ? long.MaxValue : long.MinValue);
            return scope.ReadInt64(1) == (next % 2 == 0 ? long.MaxValue : long.MinValue) ? next : -1;
        }) with {
            StateDescriptor = "atto.actor.state.v1|Counter|0:n:int:mut|1:edge:int:mut|2:on:bool:mut|",
            LayoutIdentity = "Counter|3:IIB",
            Fields = [new(Kind.Int64, Int64Default: -5), new(Kind.Int64), new(Kind.Boolean, BooleanDefault: true)]
        };
        using var c = new Cluster(code, shards: 1);
        c.Table.Tell("k");
        c.Run(0);
        foreach (var to in new[] { "b", "c", "a" }) {
            Equal(Shard.Ok, c.Move(0, to).Status, to);
            c.Table.Tell("k");
            c.Run(0);
        }
        Require(c.Values("k").SequenceEqual([-4, -3, -2, -1]), "starts at the initializer, then counts on: "
            + string.Join(',', c.Values("k")));
        var (host, isolate) = c.Nodes["a"];
        Equal(OresVmHost.AttoActorStateUpgradeStatus.Ok, host.SnapshotActorForHandoffV1(isolate,
            host.ActorsForTest(isolate).Single(), code.StateDescriptor, out var words), "snapshot");
        Require(words.SequenceEqual([new(Kind.Int64, Int64Default: -1), new(Kind.Int64, Int64Default: long.MinValue),
            new(Kind.Boolean, BooleanDefault: true)]), "words after three moves");
    }

    private static void UnreadMailMovesInOrderBeforeMailSentDuringTheMove()
    {
        using var c = new Cluster(V1, shards: 1);
        foreach (var key in new[] { "x", "y", "x", "z", "x" }) Equal(Shard.Ok, c.Table.Tell(key), key);
        Equal("x", c.Table.DispatchNext(0).Key, "oldest first");
        Equal(Shard.Ok, c.Move(0, "b").Status, "move");
        Equal(4, c.Table.Pending(0), "unread mail moved");
        c.Table.Tell("y");
        c.Run(0);
        Require(c.Out.Select(o => o.Key).SequenceEqual(["x", "y", "x", "z", "x", "y"]), "acceptance order");
        Require(c.Values("x").SequenceEqual([1, 2, 3]) && c.Values("y").SequenceEqual([1, 2]), "state and mail agree");
        Require(c.Out.Skip(1).All(o => o.Epoch == 2), "unread mail ran on the new owner");
    }

    private static void AMoveThatCannotFinishChangesNothing()
    {
        using var c = new Cluster(V1, shards: 3, smallNode: 2);
        var keys = c.KeysIn(0, 3);
        foreach (var key in keys) { c.Table.Tell(key); c.Table.Tell(key); }
        Equal(Shard.Ok, c.Table.DispatchNext(0).Status, "one ran");
        var before = c.Actors();
        var move = c.Move(0, "c"); // room for two of the three actors
        Equal(Shard.RolledBack, move.Status, "no room on the target");
        Require(move.Detail.Contains("actor admission denied"), move.Detail);
        Equal(new(0, "a", 1, false), c.Table.Placement(0), "owner and epoch stand");
        Equal(before, c.Actors(), "copies are gone");
        c.Run(0);
        foreach (var key in keys) Require(c.Values(key).SequenceEqual([1, 2]), key + " lost nothing");

        // An actor that holds a resource could not be retired afterwards.
        var (host, isolate) = c.Nodes["a"];
        var actor = host.ActorsForTest(isolate).First();
        var pin = host.PinResource(isolate, actor);
        Require(c.Move(0, "b") is { Status: Shard.RolledBack } pinned && pinned.Detail.EndsWith("Busy"), "pinned actor");
        host.RetireResource(isolate, actor, pin);
        Equal(Shard.Ok, c.Move(0, "b").Status, "after the resource is released");
    }

    private static void ACrashStaysWithItsKeyAcrossAMove()
    {
        var crash = false;
        var code = Code("maybe", scope => {
            var next = scope.AddInt64(0, 1);
            return crash ? throw new DivideByZeroException() : next;
        });
        using var c = new Cluster(code, shards: 1);
        foreach (var key in new[] { "bad", "good", "bad", "bad", "good" }) c.Table.Tell(key);
        crash = true;
        var turn = c.Table.DispatchNext(0);
        Require(turn is { Status: Shard.KeyUnavailable, Key: "bad", Failure: DivideByZeroException }, "reported");
        crash = false;
        Equal(2L, c.Table.Undeliverable, "its two unread messages are counted");
        Equal(Key.Crashed, c.Table.KeyState("bad"), "crashed");
        Equal(1, c.Actors(), "the crashed actor is retired");
        Equal(Shard.Ok, c.Move(0, "b").Status, "a crashed key does not block the shard");
        c.Run(0);
        Require(c.Values("good").SequenceEqual([1, 2]), "its neighbour goes on");
        Equal(Shard.KeyUnavailable, c.Table.Tell("bad"), "still crashed on the new owner");
        Equal(Shard.Ok, c.Table.ResetKey("bad"), "reset");
        Equal(Shard.Ok, c.Table.Tell("bad"), "accepted");
        c.Run(0);
        Require(c.Values("bad").SequenceEqual([1L]), "fresh state after the reset");
    }

    /// <summary>The old owner is inside a handler; the shard is taken over, and later moved, without it.</summary>
    private static void TakeoverFencesTheOldOwnerAndNeverHidesLostState()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var hang = false;
        var code = Code("hangs", scope => {
            var next = scope.AddInt64(0, 1);
            if (!Volatile.Read(ref hang)) return next;
            entered.Set();
            release.Wait();
            return next;
        });
        using var c = new Cluster(code, shards: 1, deadline: TimeSpan.FromMilliseconds(50));
        c.Table.Tell("k");
        c.Table.Tell("n");
        c.Run(0);
        c.Table.Tell("k");
        c.Table.Tell("n");
        Volatile.Write(ref hang, true);
        var stuck = Task.Run(() => c.Table.DispatchNext(0));
        Require(entered.Wait(10_000), "handler runs");
        Volatile.Write(ref hang, false);
        Equal(Shard.Busy, c.Table.DispatchNext(0).Status, "one message at a time per shard");
        Require(c.Move(0, "b") is { Status: Shard.RolledBack } late && late.Detail.Contains("deadline"), "drain deadline");
        Equal(new(Shard.StaleEpoch, 1, 0, "epoch 1"), c.Table.TakeOver(0, "b", 7), "stale takeover");
        Equal(new(Shard.Ok, 2, 0, "2 actors lost"), c.Table.TakeOver(0, "b", 1), "takeover does not wait");
        Equal(2L, c.Table.Undeliverable, "accepted, unanswered messages are counted");
        Equal(Shard.StaleEpoch, c.Table.Tell("k", placementEpoch: 1), "an old placement is refused");
        Equal(Shard.KeyUnavailable, c.Table.Tell("k", placementEpoch: 2), "lost, not silently fresh");
        Equal(Key.Lost, c.Table.KeyState("k"), "lost");
        c.Table.ResetKey("k");
        Equal(Shard.Ok, c.Table.Tell("k"), "after a reset");
        c.Run(0); // while the old owner is still inside its handler
        Require(c.Values("k").SequenceEqual([1L, 1L]), "fresh state on the new owner");
        release.Set();
        Equal(Shard.StaleEpoch, stuck.GetAwaiter().GetResult().Status, "the old owner's reply");
        Equal(1L, c.Table.StaleOutputs, "is discarded");
        Equal(2, c.Values("k").Length, "and never reaches the sink");
        Equal(1, c.Actors(), "its actors are retired once its handler returns");
    }

    private static void RefusalsAndLimits()
    {
        using var c = new Cluster(V1, shards: 1, parked: 2, sink: (_, _, _) => { });
        Equal(Shard.Idle, c.Table.DispatchNext(0).Status, "nothing to run");
        for (var i = 0; i < 1024; i++) Equal(Shard.Ok, c.Table.Tell("k"), "mailbox");
        Equal(Shard.Backpressure, c.Table.Tell("k"), "a full mailbox refuses");
        Equal(1024, c.Table.Pending(0), "and accepts nothing");
        Equal(Shard.Ok, c.Move(0, "b").Status, "a full mailbox moves");
        Equal(1024, c.Table.Pending(0), "whole");
        Equal(new(Shard.StaleEpoch, 2, 0, "epoch 2"), c.Table.Move(0, "a", 1), "stale move");
        Refused<ArgumentException>(() => c.Table.Move(0, "nowhere", 2), "unknown node");
        Refused<ArgumentException>(() => c.Table.Tell("\n"), "bad key");
        c.Table.Dispose();
        Equal(0, c.Actors(), "dispose retires everything");
        Equal(1024L, c.Table.Undeliverable, "and counts what it dropped");
        Equal(Shard.Closed, c.Table.Tell("k"), "closed");
        Equal(Shard.Closed, c.Table.Move(0, "a", 2).Status, "closed to moves");

        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("n");
        AttoShardNodeV1 Node(string name, ActorCodeGenerationV1 code) => new(name, host, host.CreateTrustedScheduler(), isolate, code);
        void Open(params AttoShardNodeV1[] nodes) => new AttoKeyedActorShardsV1("d", Type, 1, 1, nodes, (_, _, _) => { });
        Refused<ArgumentException>(() => Open(), "no nodes");
        Refused<ArgumentException>(() => Open(Node("a", V1), Node("a", V1)), "duplicate node");
        Refused<ArgumentException>(() => Open(Node("a", V1), Node("b", V2Doubles)), "unequal code");
        Refused<ArgumentException>(() => new AttoKeyedActorShardsV1("d", "Other", 1, 1, [Node("a", V1)], (_, _, _) => { }), "other type");
    }

    /// <summary>The sink runs inside a turn: it may send, but a move from there would wait for itself.</summary>
    private static void TheSinkMaySendButNotMoveItsShard()
    {
        Cluster? c = null;
        var fromSink = new List<Shard>();
        c = new Cluster(V1, shards: 1, sink: (key, epoch, value) => {
            if (value >= 3) return;
            fromSink.Add(c!.Table.Tell(key));
            fromSink.Add(c.Table.Move(0, "b", epoch).Status);
            fromSink.Add(c.Table.DispatchNext(0).Status);
        });
        using (c) {
            c.Table.Tell("k");
            c.Run(0);
            Require(fromSink.SequenceEqual([Shard.Ok, Shard.Busy, Shard.Busy, Shard.Ok, Shard.Busy, Shard.Busy]),
                string.Join(',', fromSink));
        }
    }

    /// <summary>
    /// Senders, two carriers and a mover race. Every accepted message is
    /// answered once, in order: a key's replies are 1, 2, 3, ... with no gap.
    /// The senders go on until the shards have moved often enough, so a slow
    /// mover has time for it.
    /// </summary>
    private static void NothingIsLostRepeatedOrReorderedWhileShardsMove()
    {
        using var c = new Cluster(V1, shards: 4, parked: 100_000);
        var keys = Enumerable.Range(0, 24).Select(i => "key-" + i).ToArray();
        var accepted = new long[keys.Length];
        const int each = 400, enoughMoves = 11;
        var (sending, moves) = (2, 0);
        var clock = System.Diagnostics.Stopwatch.StartNew();
        int Unanswered() => Enumerable.Range(0, 4).Sum(s => c.Table.Pending(s));
        bool MoreMoves() => Volatile.Read(ref moves) < enoughMoves && clock.Elapsed < TimeSpan.FromSeconds(40);
        var senders = Enumerable.Range(0, 2).Select(half => Task.Run(() => {
            for (var n = 0; n < each || MoreMoves(); n++) {
                // Enough to keep the actors busy, and not more than they can answer.
                while (n >= each && Unanswered() > 2 * keys.Length && MoreMoves()) Thread.Yield();
                for (var k = half; k < keys.Length; k += 2) {
                    while (c.Table.Tell(keys[k]) is not Shard.Ok) Thread.Yield();
                    accepted[k]++;
                }
            }
            Interlocked.Decrement(ref sending);
        })).ToArray();
        bool Done() => Volatile.Read(ref sending) == 0 && Unanswered() == 0;
        var carriers = Enumerable.Range(0, 2).Select(_ => Task.Run(() => {
            while (!Done()) for (var s = 0; s < 4; s++) c.Table.DispatchNext(s);
        })).ToArray();
        for (var i = 0; !Done(); i++) {
            var move = c.Move(i % 4, "abc"[i % 3].ToString());
            Require(move.Status is Shard.Ok or Shard.Busy, move.ToString());
            if (move is { Status: Shard.Ok, Detail: "" }) Interlocked.Increment(ref moves);
        }
        Require(Task.WaitAll([.. senders, .. carriers], 60_000), "finished");
        for (var k = 0; k < keys.Length; k++) {
            Require(accepted[k] >= each, $"{keys[k]} accepted: {accepted[k]}");
            Require(c.Values(keys[k]).SequenceEqual(Enumerable.Range(1, (int)accepted[k]).Select(n => (long)n)), keys[k] + " replies");
        }
        Require(moves >= enoughMoves, $"shards moved while busy: {moves}");
        Equal(keys.Length, c.Actors(), "no actor left behind");
        Equal(0L, c.Table.StaleOutputs + c.Table.Undeliverable, "nothing discarded");
    }

    public static void Run()
    {
        KeysAndShardsMatchTheSharedContract();
        ActorsKeepTheirStateWhenTheirShardMoves();
        EveryFieldMovesExactly();
        UnreadMailMovesInOrderBeforeMailSentDuringTheMove();
        AMoveThatCannotFinishChangesNothing();
        ACrashStaysWithItsKeyAcrossAMove();
        TakeoverFencesTheOldOwnerAndNeverHidesLostState();
        RefusalsAndLimits();
        TheSinkMaySendButNotMoveItsShard();
        NothingIsLostRepeatedOrReorderedWhileShardsMove();
        Console.WriteLine("PASS AttoKeyedActorShardsV1Tests");
    }
}

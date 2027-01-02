// Saved actors under load, and an operator who changes their code through the
// control socket: with the real atto-deploy if ATTO_DEPLOY names it, else with
// the same requests. The versions are native images from scripts/build-actor-image.sh.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using Atto.Generated;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Durable = Ores.Net.Runtime.Deploy.AttoDurableStatusV1;

internal static partial class AttoDurableKeyedActorsChecks
{
    private const int DeployShards = 16, DeployKeys = 48;

    /// <param name="images">A folder with the images v2, one-way and crash.</param>
    public static void Deploy(string images)
    {
        _folder = Directory.CreateTempSubdirectory("atto-dur-").FullName; // private to this user, as the socket needs
        var store = Directory.CreateTempSubdirectory("atto-dur-store-").FullName; // also private
        try {
            Deploy(images, Path.Combine(_folder, "ctl")).GetAwaiter().GetResult();
            Restart(images, Path.Combine(_folder, "ctl2"), store).GetAwaiter().GetResult();
        }
        finally {
            Directory.Delete(_folder, recursive: true);
            Directory.Delete(store, recursive: true);
        }
        Console.WriteLine($"PASS atto-deploy of saved actors, {(Environment.GetEnvironmentVariable("ATTO_DEPLOY") is { Length: > 0 } ? "real command" : "protocol only")}");
    }

    private static async Task Deploy(string images, string socket)
    {
        using var h = new Host(NewFile(), shards: DeployShards);
        var closed = new ConcurrentBag<string>();
        var opened = 0;
        var target = new AttoDurableDeployTargetV1(h.Table, h.Nodes, (path, sha256) => ActorImageV1.LoadAsync(path, sha256),
            code => [h.Node("new" + opened++, code), h.Node("new" + opened++, code)], node => closed.Add(node.Name));
        using var reactor = new SocketReadinessReactor(64);
        using var runtime = new ActorRuntime(new ActorRuntimeOptions { Dispatcher = new ActorDispatcherOptions { SharedReactor = reactor } });
        using var scheduler = runtime.CreateHostContinuationScheduler(4);
        await using var endpoint = await AttoDeployEndpointV1.OpenAsync(socket, reactor, scheduler);
        Require(endpoint.TryAdd("counters", "Counter", target), "added");
        endpoint.Start();

        // Message n of a key adds 1, so its answer is n * 1010 and one digit that
        // tells the version: 7 is the old one, 1 the new one, 5 back from the new one.
        var keys = Enumerable.Range(0, DeployKeys).Select(i => "key-" + i).ToArray();
        var answered = keys.ToDictionary(key => key, _ => (Count: 0L, Digit: 0L));
        string? wrong = null;
        var seen = 0;
        void Read()
        {
            lock (h.Out) {
                for (; seen < h.Out.Count; seen++) {
                    var (key, output) = h.Out[seen];
                    var n = answered[key].Count + 1;
                    var value = long.Parse(output[(output.IndexOf('=') + 1)..]);
                    if (!output.StartsWith($"m{n}/0=", StringComparison.Ordinal) || value / 10 != n * 101) wrong ??= $"{key}, message {n}: {output}";
                    answered[key] = (n, value % 10);
                }
            }
            if (wrong is not null) throw new Exception("durable: " + wrong);
        }
        string Digits()
        {
            lock (h.Out) Read();
            return string.Concat(keys.Select(key => answered[key].Digit).Distinct().Order());
        }

        var (stop, sent) = (false, 0);
        var carriers = Enumerable.Range(0, 2).Select(_ => Task.Factory.StartNew(() => {
            for (var idle = 0; !Volatile.Read(ref stop) || idle < 50;) {
                var ran = false;
                for (var s = 0; s < DeployShards; s++) ran |= h.Table.DispatchNext(s).Status is Durable.Ok or Durable.Stopped;
                idle = ran ? 0 : idle + 1;
                if (!ran) Thread.Sleep(1);
            }
        }, TaskCreationOptions.LongRunning)).ToArray();
        var sender = Task.Factory.StartNew(() => {
            for (var n = 1; !Volatile.Read(ref stop); n++) {
                foreach (var key in keys) h.Table.Tell(key, "m" + n, 1);
                Volatile.Write(ref sent, n);
                while (!Volatile.Read(ref stop) && Count() < (n - 5) * DeployKeys) Thread.Sleep(1);
            }
        }, TaskCreationOptions.LongRunning);
        int Count() { lock (h.Out) return h.Out.Count; }

        async Task Until(string what, Func<bool> ready)
        {
            for (var clock = Stopwatch.StartNew(); !ready(); await Task.Delay(10))
                if (clock.Elapsed > TimeSpan.FromSeconds(60)) throw new Exception($"durable: {what}: {target.State()} {target.Problem} digits {Digits()}");
        }
        async Task NewRound()
        {
            var from = Volatile.Read(ref sent) + 1;
            await Until("messages run", () => { lock (h.Out) Read(); return keys.All(key => answered[key].Count > from); });
        }
        string Image(string name) => Path.Combine(images, name);
        string Sha(string name) => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Image(name))));
        Task<string> Stage(int code, string name) => Operate(socket, code, "stage", "--image", Image(name), "--sha256", Sha(name));
        int Loaded() => int.Parse(Ask(socket, "inspect").GetAwaiter().GetResult().Split('\n').First(line => line.StartsWith("images\t", StringComparison.Ordinal))[7..]);

        await NewRound();
        Equal("7", Digits(), "the built-in version");
        Require((await Stage(1, "one-way")).Contains("INCOMPATIBLE"), "a version without a way back");
        var keyed = Field(await Ask(socket, "issue", "counters"), "operation").Split(':');
        var refused = await Ask(socket, ["stage", "counters", .. keyed, Field(await Ask(socket, "inspect"), "epoch"), Sha("v2"), Image("v2"), "argument:1"]);
        Require(refused.Contains("INVALID_ARGUMENT"), refused);
        Require((await Operate(socket, 1, "stage", "--image", Image("v2"), "--sha256", Sha("crash"))).Contains("INVALID_ARTIFACT"), "another file than promised");

        await Stage(0, "v2");
        await Operate(socket, 0, "traffic", "--percent", "25");
        await Until("a quarter of the shards", () => Enumerable.Range(0, DeployShards).Count(s => h.Table.Placement(s).Owner.StartsWith("new", StringComparison.Ordinal)) == 4);
        await NewRound();
        Equal("17", Digits(), "both versions");
        await Operate(socket, 0, "rollback");
        await Operate(socket, 0, "abort");
        await Until("the image is unloaded", () => Loaded() == 0);
        await NewRound();
        Equal("57", Digits(), "back");

        await Stage(0, "crash");
        await Operate(socket, 1, "canary", "--steps", "10,100", "--samples", "20", "--step-timeout", "60");
        await Until("the image is unloaded", () => Loaded() == 0);
        await NewRound();
        Equal("57", Digits(), "no message was lost to the bad version");

        await Stage(0, "v2");
        await Operate(socket, 0, "canary", "--steps", "10,50,100", "--samples", "100", "--step-timeout", "60");
        await NewRound();
        Equal("1", Digits(), "the new version everywhere");
        await Until("the old nodes leave", () => h.Table.Nodes.Count == 2 && closed.Contains("a") && closed.Contains("b"));
        var end = await Ask(socket, "inspect");
        Require(end.Contains("stable\t" + Sha("v2")) && end.Contains("canary\tpromoted"), end);

        Volatile.Write(ref stop, true);
        await sender;
        await Task.WhenAll(carriers);
        Read();
        Require(keys.All(key => answered[key].Count == sent && h.Table.KeyStatus(key).Reason.Length == 0), "every message ran once, in order");
        Console.WriteLine($"{sent * DeployKeys} messages to {DeployKeys} actors");
    }

    /// <summary>A process promotes a version, and the next ones start on it from the store.</summary>
    private static async Task Restart(string images, string socket, string store)
    {
        var file = NewFile();
        // The store keeps its own copy.
        var (v2, image) = (Path.Combine(images, "v2"), Path.Combine(_folder, "v2"));
        File.Copy(v2, image);
        var sha = Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(image)));
        string[] keys = [];

        async Task Process(string build, ActorCodeGenerationV1? newer, bool early, Func<Host, AttoDurableDeployTargetV1, List<string>, Task> run, ECDsa? trusted = null)
        {
            using var h = new Host(file, shards: DeployShards, newer: newer);
            var (opened, reports) = (0, new List<string>());
            var target = new AttoDurableDeployTargetV1(h.Table, h.Nodes, (path, sha256) => ActorImageV1.LoadAsync(path, sha256),
                code => [h.Node("new" + opened++, code), h.Node("new" + opened++, code)], _ => { });
            using var reactor = new SocketReadinessReactor(64);
            using var runtime = new ActorRuntime(new ActorRuntimeOptions { Dispatcher = new ActorDispatcherOptions { SharedReactor = reactor } });
            using var scheduler = runtime.CreateHostContinuationScheduler(4);
            await using var endpoint = await AttoDeployEndpointV1.OpenAsync(socket, reactor, scheduler, reports.Add);
            Require(endpoint.TryAdd("counters", "Counter", target), "added");
            if (keys.Length == 0) keys = Enumerable.Range(0, DeployKeys).Select(i => "key-" + i).ToArray();
            if (early) h.Table.DispatchNext(0);
            if (trusted is not null) {
                var q = trusted.ExportParameters(false).Q;
                var file = Path.Combine(_folder, "trusted");
                File.WriteAllText(file, $"p256 04{Convert.ToHexStringLower(q.X!)}{Convert.ToHexStringLower(q.Y!)} release\n");
                await endpoint.TrustAsync(file);
            }
            await endpoint.RestoreAsync(store, build, 60_000);
            endpoint.Start();
            await run(h, target, reports);
        }
        void Ran(Host h, int n, int digit)
        {
            foreach (var key in keys) h.Table.Tell(key, "m" + n, 1);
            h.RunAll();
            foreach (var key in keys) Equal($"m{n}/0={n * 101}{digit}", h.Of(key)[^1], key);
        }
        int New(Host h) => Enumerable.Range(0, DeployShards).Count(s => h.Table.Placement(s).Owner.StartsWith("new", StringComparison.Ordinal));
        string[] Records() => Directory.GetFiles(store, "*.record").Select(path => Path.GetFileName(path)).ToArray();
        async Task Left(Host h, int nodes)
        {
            for (var clock = Stopwatch.StartNew(); h.Table.Nodes.Count != nodes || Field(await Ask(socket, "inspect"), "images") != (nodes == 2 && New(h) != 0 ? "1" : "0"); await Task.Delay(10))
                Require(clock.Elapsed < TimeSpan.FromSeconds(60), "old versions leave: " + string.Join(',', h.Table.Nodes));
        }

        await Process("build-1", null, false, async (h, _, _) => {
            Ran(h, 1, 7);
            await Operate(socket, 0, "stage", "--image", image, "--sha256", sha);
            await Operate(socket, 0, "traffic", "--percent", "100");
            Equal(sha, Field(await Operate(socket, 0, "promote"), "after_restart"), "a restart runs it");
        });
        File.Delete(image);
        await Process("build-1", null, false, async (h, target, reports) => {
            Equal(DeployShards, New(h), "shards on the promoted version from the first message on");
            var now = await Ask(socket, "inspect");
            Require(Field(now, "stable") == sha && Field(now, "after_restart") == sha && Field(now, "stable_unhealthy") == "0", now);
            Ran(h, 2, 1); // the built-in version had saved them all
            for (var clock = Stopwatch.StartNew(); h.Table.Nodes.Count != 2; await Task.Delay(10))
                Require(clock.Elapsed < TimeSpan.FromSeconds(60), "the built-in version leaves: " + target.Problem);
            Ran(h, 3, 1);
            Equal(0, reports.Count, "reports");
        });
        await Process("build-1", null, true, async (h, _, reports) => {
            Equal(0, New(h), "a table in use stays on its version");
            Require(reports is [var report] && report.Contains("the actors are in use already"), string.Join('|', reports));
            Equal("host", Field(await Ask(socket, "inspect"), "stable"), "and says so");
        });
        await Process("build-2", Counter_M2.Generation, false, async (h, _, _) => {
            Equal("host", Field(await Ask(socket, "inspect"), "stable"), "another build runs its own version");
            Ran(h, 4, 5);
        });
        // With trusted keys the same holds for saved actors: no image without a signature, now or after a restart.
        using (ECDsa ours = ECDsa.Create(ECCurve.NamedCurves.nistP256), theirs = ECDsa.Create(ECCurve.NamedCurves.nistP256)) {
            await Process("build-1", null, false, async (h, _, _) => {
                var id = Field(await Ask(socket, "issue", "counters"), "operation").Split(':');
                string[] stage = ["stage", "counters", .. id, Field(await Ask(socket, "inspect"), "epoch"), sha, v2];
                string Signed(ECDsa key) => "signature:" + Convert.ToHexStringLower(key.SignData(Encoding.UTF8.GetBytes($"atto-actor-image/1\nsha256\t{sha}\ncohort\tcounters\n"), HashAlgorithmName.SHA256));
                foreach (string[] refused in new[] { stage, [.. stage, Signed(theirs)] }) Require((await Ask(socket, refused)).Contains("\t1\tINVALID_ARTIFACT\nran\t0\n"), "not signed");
                Require((await Ask(socket, [.. stage, Signed(ours)])).Contains("\nresult\tOK\n"), "signed");
                await Operate(socket, 0, "traffic", "--percent", "100");
                Equal(sha, Field(await Operate(socket, 0, "promote"), "after_restart"), "a restart runs it");
            }, ours);
            await Process("build-1", null, false, async (h, _, reports) => {
                Equal("host", Field(await Ask(socket, "inspect"), "stable"), "signed by a key that is not trusted any more");
                Require(reports is [var report] && report.Contains("no trusted key signed the stored one"), string.Join('|', reports));
            }, theirs);
            await Process("build-1", null, false, async (h, _, _) => Equal(DeployShards, New(h), "signed by a trusted key"), ours);
        }

        // A process that ends while a version is being tried: its keys go on with the version before it.
        var crash = Path.Combine(images, "crash");
        foreach (var percent in new[] { 0, 30, 100 }) {
            (file, keys) = (NewFile(), []);
            File.Copy(v2, image, overwrite: true);
            await Process("build-3", null, false, async (h, _, _) => {
                Ran(h, 1, 7);
                await Operate(socket, 0, "stage", "--image", image, "--sha256", sha);
                if (percent != 0) await Operate(socket, 0, "traffic", "--percent", percent.ToString());
                foreach (var key in keys) h.Table.Tell(key, "m2", 1);
                h.RunAll();
                Equal(percent == 0 ? 0 : percent == 100 ? DeployShards : 5, New(h), "shards on the new version");
                Require(Records() is [var record] && record == "counters+" + sha + ".record", string.Join(',', Records()));
            });
            File.Delete(image);
            await Process("build-3", null, false, async (h, _, reports) => {
                Equal(0, New(h), "the version that was being tried gets no shard");
                Equal("host", Field(await Ask(socket, "inspect"), "stable"), "nor is it the stable one");
                foreach (var key in keys) h.Table.Tell(key, "m3", 1);
                h.RunAll();
                foreach (var key in keys) Require(h.Of(key)[^1].StartsWith("m3/0=303", StringComparison.Ordinal), key + ": " + h.Of(key)[^1]);
                await Left(h, 2);
                Equal(0, reports.Count, "reports: " + string.Join('|', reports));
            });
            await Process("build-3", null, false, async (h, _, reports) => {
                Equal(2, h.Table.Nodes.Count, "nothing is left of it");
                foreach (var key in keys) h.Table.Tell(key, "m4", 1);
                h.RunAll();
                foreach (var key in keys) Require(h.Of(key)[^1].StartsWith("m4/0=404", StringComparison.Ordinal), key + ": " + h.Of(key)[^1]);
                Equal(0, reports.Count, "reports: " + string.Join('|', reports));
                await Task.CompletedTask;
            });
        }
        // The same on top of a promoted version, and without the image.
        (file, keys) = (NewFile(), []);
        await Process("build-4", null, false, async (h, _, _) => {
            Ran(h, 1, 7);
            await Operate(socket, 0, "stage", "--image", v2, "--sha256", sha);
            await Operate(socket, 0, "traffic", "--percent", "100");
            await Operate(socket, 0, "promote");
            Ran(h, 2, 1);
            Require(Records() is ["counters.record"], "a recorded promotion ends the trial: " + string.Join(',', Records()));
            await Operate(socket, 0, "stage", "--image", crash, "--sha256", Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(crash))));
            await Operate(socket, 0, "traffic", "--percent", "30");
        });
        await Process("build-4", null, false, async (h, _, reports) => {
            Equal(DeployShards, New(h), "the promoted version");
            Ran(h, 3, 1);
            await Left(h, 2);
            Require(Records() is ["counters.record"], string.Join(',', Records()));
            Equal(0, reports.Count, "reports: " + string.Join('|', reports));
        });
        (file, keys) = (NewFile(), []);
        await Process("build-5", null, false, async (h, _, _) => {
            Ran(h, 1, 7);
            await Operate(socket, 0, "stage", "--image", v2, "--sha256", sha);
            await Operate(socket, 0, "traffic", "--percent", "100");
            Ran(h, 2, 1);
        });
        File.Delete(Path.Combine(store, sha + ".image"));
        await Process("build-5", null, false, async (h, _, reports) => {
            Require(reports is [var report] && report.Contains("cannot be taken back"), string.Join('|', reports));
            foreach (var key in keys) h.Table.Tell(key, "m3", 1);
            h.RunAll();
            Require(keys.All(key => h.Table.KeyStatus(key).Reason.Length != 0), "without it the keys stop");
            Require(Records() is [var record] && record == "counters+" + sha + ".record", "and the record stays");
            await Operate(socket, 0, "stage", "--image", v2, "--sha256", sha);
            foreach (var key in keys) h.Table.Resume(key, AttoDurableResumeV1.Retry);
            h.RunAll();
            foreach (var key in keys) Require(h.Of(key)[^1].StartsWith("m3/0=303", StringComparison.Ordinal), key + ": " + h.Of(key)[^1]);
            await Operate(socket, 0, "abort");
            await Left(h, 2);
        });
        Equal(0, Records().Length, "records: " + string.Join(',', Records()));
        Console.WriteLine("PASS saved actors start on the promoted version");
    }

    private static async Task<string> Ask(string socket, params string[] fields)
    {
        using var client = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        await client.ConnectAsync(new UnixDomainSocketEndPoint(socket));
        await client.SendAsync(Encoding.UTF8.GetBytes("atto-deploy-control/1\t" + string.Join('\t', fields) + "\n"));
        using var reply = new MemoryStream();
        var part = new byte[4096];
        for (int count; (count = await client.ReceiveAsync(part).WaitAsync(TimeSpan.FromSeconds(60))) != 0;) reply.Write(part, 0, count);
        var text = Encoding.UTF8.GetString(reply.ToArray());
        return text.EndsWith("end\n", StringComparison.Ordinal) ? text : throw new Exception("durable: no whole reply: " + text);
    }

    private static string Field(string reply, string key) => reply.Split('\n').LastOrDefault(line => line.StartsWith(key + "\t", StringComparison.Ordinal))?[(key.Length + 1)..] ?? "";

    /// <summary>One command of atto-deploy. It must exit with <paramref name="code"/>.</summary>
    private static async Task<string> Operate(string socket, int code, string verb, params string[] options)
    {
        int actual;
        string text;
        if (Environment.GetEnvironmentVariable("ATTO_DEPLOY") is { Length: > 0 } command) {
            var start = new ProcessStartInfo(command, [verb, "--socket", socket, "--cohort", "counters", .. options]) { RedirectStandardOutput = true, RedirectStandardError = true };
            using var run = Process.Start(start)!;
            var (output, errors) = (run.StandardOutput.ReadToEndAsync(), run.StandardError.ReadToEndAsync());
            await run.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(120));
            (actual, text) = (run.ExitCode, await output + await errors);
        }
        else {
            string Option(string name) => options[Array.IndexOf(options, "--" + name) + 1];
            string Bps(string percent) => percent + "00";
            var epoch = Field(await Ask(socket, "inspect"), "epoch");
            var id = Field(await Ask(socket, "issue", "counters"), "operation").Split(':');
            string[] rest = verb switch {
                "stage" => [Option("sha256"), Option("image")],
                "traffic" => [Bps(Option("percent"))],
                "rollback" => ["0"],
                "canary" => [string.Join(',', Option("steps").Split(',').Select(Bps)), $"{Option("samples")},{Option("step-timeout")}000,0"],
                _ => []
            };
            text = await Ask(socket, [verb switch { "rollback" => "traffic", "canary" => "canary-start", _ => verb }, "counters", .. id, epoch, .. rest]);
            actual = text.StartsWith("atto-deploy-control/1\t0\t", StringComparison.Ordinal) ? 0 : 1;
            if (verb == "canary" && actual == 0) {
                string phase;
                while ((phase = Field(await Ask(socket, "inspect"), "canary")) == "running") await Task.Delay(20);
                (actual, text) = (phase == "promoted" ? 0 : 1, phase);
            }
        }
        Equal(code, actual, $"{verb} {string.Join(' ', options)}\n{text}\nexit status");
        return text;
    }
}

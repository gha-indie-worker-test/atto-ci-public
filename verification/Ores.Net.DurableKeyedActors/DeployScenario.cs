// Saved actors under load, and an operator who changes their code through the
// control socket: with the real atto-deploy if ATTO_DEPLOY names it, else with
// the same requests. The versions are native images from scripts/build-actor-image.sh.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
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
        try { Deploy(images, Path.Combine(_folder, "ctl")).GetAwaiter().GetResult(); }
        finally { Directory.Delete(_folder, recursive: true); }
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

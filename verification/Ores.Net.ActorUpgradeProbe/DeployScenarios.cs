// What `atto-deploy` does to the live actors of a running program. The same
// scenarios run with the real command if ATTO_DEPLOY names it. Otherwise
// Operator speaks the protocol itself, as the command would.
using System.Diagnostics;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Ores.Net.Runtime.Deploy;

internal sealed record Reply(int Code, string Status, IReadOnlyList<(string Key, string Value)> Fields)
{
    internal string? Get(string key) => Fields.FirstOrDefault(field => field.Key == key).Value;
}

/// <summary>A kind of actors whose work between requests always fails. The others must not notice.</summary>
internal sealed class BrokenTarget : IAttoDeployTargetV1
{
    public Task<object> LoadAsync(string path, string sha256) => throw new InvalidDataException("broken");
    public bool Retire(object image) => true;
    public AttoDeployStateV1 State() => new(1, 0, null, null, 0, 0, 0, 0, null);
    public AttoDeployOutcomeV1 Run(AttoDeployChangeV1 change, long expectedEpoch) => new(AttoDeployRouteV1.InvalidArgument);
    public bool Tick(long milliseconds) => throw new InvalidOperationException("broken");
}

/// <summary>A program with its control socket, and the operator's commands for it.</summary>
internal sealed class Operator(App app, string socket, Func<string, string> image) : IAsyncDisposable
{
    private static readonly string? Command = Environment.GetEnvironmentVariable("ATTO_DEPLOY") is { Length: > 0 } path ? path : null;
    private int _jobs;

    internal static bool HasCommand => Command is not null;

    internal static async Task<(int Code, string Text)> Run(string[] arguments, string? directory = null)
    {
        var start = new ProcessStartInfo(Command!, arguments) { RedirectStandardOutput = true, RedirectStandardError = true };
        if (directory is not null) start.Environment["ATTO_DEPLOY_DIR"] = directory;
        using Process run = Process.Start(start)!;
        Task<string> output = run.StandardOutput.ReadToEndAsync(), errors = run.StandardError.ReadToEndAsync();
        await run.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(90));
        return (run.ExitCode, await output + await errors);
    }

    /// <summary>Runs the real command for services in this directory, if there is one.</summary>
    internal static Func<string, string[], Task>? Found => Command is null ? null : async (directory, arguments) =>
    {
        var (code, text) = await Run(arguments, directory);
        Scenarios.Same(code, 0, $"{string.Join(' ', arguments)}\n{text}\nexit status");
    };

    /// <summary>One real command for the workers of several processes, and what it printed.</summary>
    internal static async Task<string> Together(int code, IEnumerable<Operator> processes, string verb, params string[] options)
    {
        var (actual, text) = await Run([verb, .. processes.SelectMany(each => new[] { "--socket", each.Socket }), "--cohort", "Worker", .. options]);
        Scenarios.Same(actual, code, $"{verb} {string.Join(' ', options)}\n{text}\nexit status");
        return text;
    }
    internal App App => app;
    internal string Socket => socket;
    internal static string Digest(string path) => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path)));
    internal string Image(string name) => image(name);
    internal string Digests(string name) => Digest(image(name));

    internal static async Task<Operator> StartAsync(string program, Func<string, string> image, int drain = 30000, string? store = null, int confirm = 0, string[]? under = null, string? trust = null, string? policy = null)
    {
        // A socket path may have 103 bytes, and its directory must be private.
        string socket = Path.Combine(Directory.CreateTempSubdirectory("atto-dep-").FullName, "ctl");
        return new Operator(await App.StartAsync(image(program), socket, drain, store, confirm, under, trust, policy), socket, image);
    }

    public async ValueTask DisposeAsync()
    {
        await app.DisposeAsync();
        string directory = Path.GetDirectoryName(socket)!;
        if (Directory.Exists(directory)) Directory.Delete(directory, recursive: true); // two processes may share it
    }

    /// <summary>What the process answers to these bytes. Empty if it says nothing.</summary>
    internal async Task<string> Raw(string text, bool end = false)
    {
        using var client = await Connect(text);
        if (end) try { client.Shutdown(SocketShutdown.Send); } catch (SocketException) { }
        var reply = new MemoryStream();
        var part = new byte[4096];
        try { for (int count; (count = await client.ReceiveAsync(part).WaitAsync(TimeSpan.FromSeconds(30))) != 0;) reply.Write(part, 0, count); }
        catch (SocketException) { }
        return Encoding.UTF8.GetString(reply.ToArray());
    }

    internal async Task<Socket> Connect(string text)
    {
        var client = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        await client.ConnectAsync(new UnixDomainSocketEndPoint(socket));
        try { await client.SendAsync(Encoding.Latin1.GetBytes(text)); } catch (SocketException) { }
        return client;
    }

    internal async Task<Reply> Ask(params object[] fields)
    {
        string text = await Raw("atto-deploy-control/1\t" + string.Join('\t', fields) + "\n");
        if (!text.EndsWith("end\n", StringComparison.Ordinal)) throw new Failed($"{string.Join(' ', fields)}: no whole reply: '{text}'");
        string[] lines = text.Split('\n')[..^2], head = lines[0].Split('\t');
        Scenarios.Same(head[0], "atto-deploy-control/1", "protocol");
        return new(int.Parse(head[1]), head[2], [.. lines.Skip(1).Select(line => line.Split('\t', 2)).Select(pair => (pair[0], pair[1]))]);
    }

    internal async Task<(string Space, string Sequence)> Issue(string cohort)
    {
        string[] id = (await Ask("issue", cohort)).Get("operation")!.Split(':');
        return (id[0], id[1]);
    }

    internal async Task<Dictionary<string, string>> Inspect(string cohort = "Worker")
    {
        var fields = new Dictionary<string, string>();
        string found = "";
        foreach (var (key, value) in (await Ask("inspect")).Fields)
            if (key == "cohort") found = value;
            else if (found == cohort || key == "images") fields[key] = value;
        return fields;
    }

    /// <summary>One command, with the arguments of `atto-deploy`. Its exit status must be <paramref name="code"/>.</summary>
    internal async Task Deploy(int code, string verb, string cohort, params string[] options)
    {
        int actual;
        string text = "";
        if (Command is not null) (actual, text) = await Run([verb, "--socket", socket, "--cohort", cohort, .. options]);
        else (actual, text) = await Speak(verb, cohort, options);
        Scenarios.Same(actual, code, $"{verb} {cohort} {string.Join(' ', options)}\n{text}\n{string.Join('\n', app.Errors)}\nexit status");
    }

    private async Task<(int, string)> Speak(string verb, string cohort, string[] options)
    {
        string? Option(string name) => Array.IndexOf(options, "--" + name) is >= 0 and var at ? options[at + 1] : null;
        static string Bps(string percent) => ((int)(decimal.Parse(percent, System.Globalization.CultureInfo.InvariantCulture) * 100)).ToString();
        var before = await Inspect(cohort);
        string epoch = Option("epoch") ?? before["epoch"];
        var (space, sequence) = await Issue(cohort);
        // The position of an argument that is given by name.
        string Key(string name) => "argument:" + (char.IsAsciiDigit(name[0]) ? name : (Array.FindIndex(before["arguments"].Split(','),
            argument => argument.StartsWith(name + ":", StringComparison.Ordinal)) + 1).ToString());
        object[] request = verb switch
        {
            "stage" => [space, sequence, epoch, Option("sha256")!, Option("image")!, .. Option("key-argument") is { } argument ? new[] { Key(argument) } : [],
                .. Option("drain-policy") is { } policy ? new[] { "drain:" + policy } : []],
            "traffic" => [space, sequence, epoch, Bps(Option("percent")!)],
            "rollback" when before.GetValueOrDefault("canary") == "running" => [space, sequence],
            "rollback" => [space, sequence, epoch, "0"],
            "canary" => [space, sequence, epoch, string.Join(',', Option("steps")!.Split(',').Select(Bps)),
                $"{Option("samples")},{int.Parse(Option("step-timeout")!) * 1000},{Option("failures") ?? "0"}"],
            _ => [space, sequence, epoch]
        };
        string sent = verb switch { "rollback" => request.Length == 2 ? "canary-cancel" : "traffic", "canary" => "canary-start", _ => verb };
        Reply reply = await Ask([sent, cohort, .. request]);
        string text = string.Join('\n', reply.Fields.Select(field => field.Key + "\t" + field.Value));
        if (reply.Code != 0 || verb != "canary" || Option("wait") == "0") return (reply.Code == 0 ? 0 : 1, reply.Status + "\n" + text);
        for (;; await Task.Delay(20))
            if ((await Inspect(cohort))["canary"] is not "running" and var phase) return (phase == "promoted" ? 0 : 1, phase);
    }

    internal Task Stage(int code, string name, string cohort = "Worker", string? sha256 = null) =>
        Deploy(code, "stage", cohort, "--image", image(name), "--sha256", sha256 ?? Digests(name));
    internal Task Worker(int code, string verb, params string[] options) => Deploy(code, verb, "Worker", options);
    internal Task Traffic(int code, string percent, string cohort = "Worker") => Deploy(code, "traffic", cohort, "--percent", percent);

    internal async Task Until(string what, Func<Task<bool>> ready)
    {
        for (var clock = Stopwatch.StartNew(); !await ready(); await Task.Delay(10))
            if (clock.Elapsed > TimeSpan.FromSeconds(60)) throw new Failed($"{what}\n{string.Join('\n', app.Lines.TakeLast(20))}\n{string.Join('\n', app.Errors)}");
    }

    /// <summary>One job for each of the eight workers, as the versions that did them.</summary>
    internal async Task<string> Work()
    {
        app.Send("all");
        string job = (++_jobs).ToString();
        string[][] Done() => [.. app.Lines.Select(line => line.Split(' ')).Where(words => words is [_, "worker", _, "job", var number] && number == job)];
        await Until($"job {job} is not done", () => Task.FromResult(Done().Length >= 8));
        string[][] done = Done();
        Scenarios.Same(string.Join("", done.Select(words => words[2]).Order()), "01234567", "every worker did its job once and kept its count");
        return string.Join(' ', done.Select(words => words[0]).Order());
    }
    internal void Skip() => ++_jobs;
}

internal static class DeployScenarios
{
    private static string All(string version) => string.Join(' ', Enumerable.Repeat(version, 8));
    private static void Same<T>(T actual, T expected, string what) => Scenarios.Same(actual, expected, what);
    private static string Show(Dictionary<string, string> cohort, params string[] keys) => string.Join(' ', keys.Select(key => cohort.GetValueOrDefault(key, "-")));
    private static readonly string[] Quick = ["--steps", "50,100", "--samples", "4", "--step-timeout", "60"];

    private static readonly string[] Names = ["ann", "bob", "chloé", "dan", "", "fay"];
    private static readonly long[] Numbers = [-1, 0, 1, 2, 3, long.MaxValue];

    /// <summary>Which version each customer of the shop should have at a share, by the shared rule.</summary>
    private static string Split(string sha256, int bps, bool carts)
    {
        ulong salt = Convert.ToUInt64(sha256[..16], 16);
        string Version(ulong key) => AttoDeployRouteV1.Bucket(salt, key) < bps ? "v2" : "v1";
        return string.Join(' ', carts ? Names.Select(name => Version(AttoDeployRouteV1.TextKey(name))) : Numbers.Select(number => Version((ulong)number)));
    }

    /// <summary>A share at which only one of ann and bob has the version.</summary>
    private static int Between(string sha256)
    {
        ulong salt = Convert.ToUInt64(sha256[..16], 16);
        return (AttoDeployRouteV1.Bucket(salt, AttoDeployRouteV1.TextKey("ann")) + AttoDeployRouteV1.Bucket(salt, AttoDeployRouteV1.TextKey("bob")) + 1) / 2;
    }
    private static string Percent(int bps) => (bps / 100m).ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>Asks every actor of the shop. Both carts of a customer must run one version, unless a canary is moving them.</summary>
    private static async Task<(string Carts, string Accounts)> Customers(Operator app, bool moving = false)
    {
        int from = app.App.Lines.Length;
        app.App.Send("all");
        Match[] Answers() => [.. app.App.Lines.Skip(from).Select(line => Regex.Match(line, "^(v[0-9]) (cart|account) (.*?)( [0-9]+)?$")).Where(match => match.Success)];
        await app.Until("the shop does not answer", () => Task.FromResult(Answers().Length >= 18));
        string Of(string kind, IEnumerable<string> names) => string.Join(' ', names.Select(name =>
        {
            string[] found = [.. Answers().Where(answer => answer.Groups[2].Value == kind && answer.Groups[3].Value == name).Select(answer => answer.Groups[1].Value).Distinct()];
            if (found.Length == 1 || moving && found.Length != 0) return found[0];
            throw new Failed($"{kind} \"{name}\" runs {found.Length} versions");
        }));
        return (Of("cart", Names), Of("account", Numbers.Select(number => number.ToString(System.Globalization.CultureInfo.InvariantCulture))));
    }

    private static string[] Started(Operator app, int from) => [.. app.App.Lines.Skip(from).Where(line => line.Contains(" cart ", StringComparison.Ordinal)).Order(StringComparer.Ordinal)];
    private static Task StageByKey(Operator app, int code, string name, string cohort, string argument) =>
        app.Deploy(code, "stage", cohort, "--image", app.Image(name), "--sha256", app.Digests(name), "--key-argument", argument);

    /// <summary>Runs the program several times, one after the other, on one store.</summary>
    internal static async Task WithStore(Func<string, Func<string, int, Func<Operator, Task>, Task>, Task> run, Func<string, string> image)
    {
        string store = Directory.CreateTempSubdirectory("atto-store-").FullName;
        try
        {
            await run(store, async (program, confirm, body) =>
            {
                await using Operator app = await Operator.StartAsync(program, image, store: store, confirm: confirm);
                await body(app);
            });
        }
        finally { Directory.Delete(store, recursive: true); }
    }
    private static async Task Replace(Operator app, string version, string cohort = "Worker")
    {
        await app.Stage(0, version, cohort);
        await app.Traffic(0, "100", cohort);
        await app.Deploy(0, "promote", cohort);
    }
    private static string[] Stored(string store, string extension) => [.. Directory.GetFiles(store, "*" + extension).Select(path => Path.GetFileNameWithoutExtension(path)!).Order(StringComparer.Ordinal)];
    private static void Kept(string store, params string[] digests) => Same(string.Join(' ', Stored(store, ".image")), string.Join(' ', digests.Order(StringComparer.Ordinal)), "stored images");

    /// <summary>atto-deploy-crash of atto-deploy.rs. Without it, no crash between two writes to the store is tested.</summary>
    internal static readonly string? Crash = Environment.GetEnvironmentVariable("ATTO_DEPLOY_CRASH") is { Length: > 0 } path ? path : null;

    private static void CopyStore(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (string path in Directory.GetFiles(from)) File.Copy(path, Path.Combine(to, Path.GetFileName(path)));
    }

    /// <summary>Every moment at which the process or the power can fail while the store is written.
    /// After each of them a new process must run the version that the last reply promised.</summary>
    private static async Task Crashes(Operator other, string crash)
    {
        string work = Directory.CreateTempSubdirectory("atto-crash-").FullName, store = Path.Combine(work, "store");
        if (!OperatingSystem.IsWindows()) Directory.CreateDirectory(store, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        string second = other.Digests("crew-v2"), third = other.Digests("crew-v3");
        int lives = 0, states = 0;

        async Task<(int Code, string Output, string Errors)> Check(int life, string program, params string[] options)
        {
            string At(string name) => Path.Combine(work, name + life);
            var start = new ProcessStartInfo(crash, ["check", "--before", At("before"), "--trace", At("trace"), "--after", At("after"), "--cohort", "Worker", "--jobs", "4", .. options,
                "--", .. App.Self("child", other.Image(program), "/none", "{socket}", "30000", "{store}", "600000")]) { RedirectStandardOutput = true, RedirectStandardError = true };
            using Process run = Process.Start(start)!;
            Task<string> output = run.StandardOutput.ReadToEndAsync(), errors = run.StandardError.ReadToEndAsync();
            await run.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(300));
            return (run.ExitCode, await output, await errors);
        }
        async Task Life(string program, string stable, Func<Operator, Task> body)
        {
            int life = ++lives;
            CopyStore(store, Path.Combine(work, "before" + life));
            await using (Operator app = await Operator.StartAsync(program, other.Image, store: store, confirm: 50, under: [crash, "record", "--store", store, "--trace", Path.Combine(work, "trace" + life), "--"]))
            {
                Same((await app.Inspect())["stable"], stable, "life " + life);
                await body(app);
                await app.App.Kill();
            }
            CopyStore(store, Path.Combine(work, "after" + life));
            var (code, output, errors) = await Check(life, program);
            Same(code, 0, $"life {life}\n{output}{errors}");
            states += int.Parse(Regex.Match(output, "states\t([0-9]+)").Groups[1].Value);
        }
        try
        {
            await Life("crew", "host", async app =>
            {
                await Replace(app, "crew-v2");
                await Replace(app, "crew-v3");
                await Replace(app, "crew-v2");
                await app.Stage(0, "crew-v3"); // never promoted
                await app.Worker(0, "abort");
                Same((await app.Inspect())["after_restart"], second, "promoted");
            });
            // The check can fail: it sees when the first image had not been flushed.
            var (code, _, errors) = await Check(1, "crew", "--ignore-flush", "2");
            Same((code, errors.Contains("LOST", StringComparison.Ordinal)), (1, true), "without a flush\n" + errors);
            // On a stored version, with what a crash left behind.
            File.WriteAllText(Path.Combine(store, "+record"), "cut");
            File.WriteAllText(Path.Combine(store, "+image"), "cut");
            await Life("crew", second, async app =>
            {
                await app.Until("the start is not confirmed", async () => !(await app.Inspect()).ContainsKey("unconfirmed_starts"));
                await Replace(app, "crew-v3");
                Same((await app.Inspect())["after_restart"], third, "promoted");
            });
            // An ordinary release.
            await Life("crew-v3", "host", async app =>
            {
                await Replace(app, "crew-v2");
                Same((await app.Inspect())["after_restart"], second, "promoted");
            });
            if (states < 40) throw new Failed($"only {states} states");
        }
        finally { Directory.Delete(work, recursive: true); }
        await other.App.Finish();
    }

    /// <summary>One canary in three processes, and one of them is killed in the middle of a step and starts again.
    /// The new version goes back everywhere, and all three run the promoted one. The next try succeeds.</summary>
    private static async Task RestartInCanary(Operator other)
    {
        const int dies = 2;
        string second = other.Digests("crew-v2"), third = other.Digests("crew-v3");
        string[] stores = [.. Enumerable.Range(0, 3).Select(_ => Directory.CreateTempSubdirectory("atto-store-").FullName)];
        var apps = new List<Operator>();
        async Task Restart()
        {
            string socket = apps[dies].Socket;
            await apps[dies].App.Kill();
            await apps[dies].App.DisposeAsync();
            apps[dies] = new Operator(await App.StartAsync(other.Image("crew"), socket, 30000, stores[dies], 50), socket, other.Image);
        }
        async Task Everywhere(string version, string digest, string what)
        {
            foreach (Operator app in apps)
            {
                Same(await app.Work(), All(version), what);
                Same(Show(await app.Inspect(), "stable", "candidate", "candidate_bps", "after_restart"), $"{digest} none 0 {digest}", what);
            }
        }
        Task<string> Stage(string name) => Operator.Together(0, apps, "stage", "--image", other.Image(name), "--sha256", other.Digests(name));
        try
        {
            foreach (string store in stores) apps.Add(await Operator.StartAsync("crew", other.Image, store: store, confirm: 50));
            await Stage("crew-v2");
            await Operator.Together(0, apps, "traffic", "--percent", "100");
            await Operator.Together(0, apps, "promote");
            await Everywhere("v2", second, "promoted");

            await Stage("crew-v3");
            Task<string> ended = Operator.Together(1, apps, "canary", Quick);
            // Two of them pass the first step. The third gets no mail, so nobody goes on.
            foreach (Operator app in apps)
                await app.Until("the canary has not started", async () => ended.IsCompleted || (await app.Inspect()).GetValueOrDefault("canary") == "running");
            foreach (Operator app in apps.Where((_, i) => i != dies))
                await app.Until("the step does not pass", async () => { await app.Work(); return ended.IsCompleted || (await app.Inspect()).GetValueOrDefault("canary_waiting") == "1"; });
            Same(Show(await apps[dies].Inspect(), "canary", "canary_step", "canary_waiting"), "running 1/2 0", "before it dies");
            Same(ended.IsCompleted, false, "the command waits");
            await Restart();
            string text = await ended;
            Same(text.Contains("taking the new version back everywhere", StringComparison.Ordinal), true, text);
            Same(Regex.Count(text, "^outcome\trolled-back$", RegexOptions.Multiline), 2, text);
            await Everywhere("v2", second, "after the crash");

            await Stage("crew-v3");
            ended = Operator.Together(0, apps, "canary", Quick);
            while (!ended.IsCompleted) foreach (Operator app in apps) await app.Work();
            Same(Regex.Count(await ended, "^outcome\tpromoted$", RegexOptions.Multiline), 3, await ended);
            await Everywhere("v3", third, "the next try");
            await Restart();
            await Everywhere("v3", third, "a crash after the promotion");
            foreach (Operator app in apps) await app.App.Finish();
            await other.App.Finish();
        }
        finally
        {
            foreach (Operator app in apps) await app.DisposeAsync();
            foreach (string store in stores) Directory.Delete(store, recursive: true);
        }
    }

    /// <summary>A key made for one test, what it signs, and its line in the file of trusted keys.</summary>
    private sealed class DeployKey : IDisposable
    {
        private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        internal string Line(string name)
        {
            ECPoint q = _key.ExportParameters(false).Q;
            return $"p256 04{Convert.ToHexStringLower(q.X!)}{Convert.ToHexStringLower(q.Y!)} {name}";
        }
        internal string Pem => _key.ExportPkcs8PrivateKeyPem();
        internal string Sign(string sha256, string cohort = "Worker") => Convert.ToHexStringLower(
            _key.SignData(Encoding.UTF8.GetBytes($"atto-actor-image/1\nsha256\t{sha256}\ncohort\t{cohort}\n"), HashAlgorithmName.SHA256));
        public void Dispose() => _key.Dispose();
    }

    /// <summary>Only images that are signed with a trusted key get into the process, also after a restart.</summary>
    private static async Task SignedOnly(Operator other)
    {
        string work = Directory.CreateTempSubdirectory("atto-sign-").FullName, store = Path.Combine(work, "store");
        Directory.CreateDirectory(store);
        if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(store, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        using DeployKey ours = new(), next = new(), theirs = new();
        string Trust(string name, params string[] lines)
        {
            string path = Path.Combine(work, name);
            File.WriteAllText(path, string.Join('\n', lines));
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.OtherRead);
            return path;
        }
        string one = Trust("1", "# who may deploy", "", ours.Line("ours"), ""), both = Trust("2", ours.Line("a key"), next.Line("next")), others = Trust("3", next.Line("next"));
        string v2 = other.Digests("crew-v2"), v3 = other.Digests("crew-v3");
        async Task Run(string? trust, Func<Operator, Task> body)
        {
            await using Operator app = await Operator.StartAsync("crew", other.Image, store: store, confirm: 50, trust: trust);
            await body(app);
        }
        try
        {
            await Run(one, async app =>
            {
                Same((await app.Inspect())["trusted_keys"] + (await app.Inspect("Late"))["trusted_keys"], "11", "trusted keys");
                var (space, sequence) = await app.Issue("Worker");
                Task<Reply> Stage(string version, params object[] options) =>
                    app.Ask(["stage", "Worker", space, sequence, (object)"1", app.Digests(version), app.Image(version), .. options]);
                string good = ours.Sign(v2);
                foreach (var (why, options) in new (string, object[])[] { ("no signature", []), ("another option only", ["argument:1"]), ("another key", ["signature:" + theirs.Sign(v2)]),
                    ("for another actor type", ["signature:" + ours.Sign(v2, "Late")]), ("for another image", ["signature:" + ours.Sign(v3)]), ("cut short", ["signature:" + good[2..]]),
                    ("upper case", ["signature:" + good.ToUpperInvariant()]), ("zeros", ["signature:" + new string('0', 128)]) })
                {
                    Reply refused = await Stage("crew-v2", options);
                    Same($"{refused.Status} {refused.Get("ran")} {refused.Get("error") is not null}", "INVALID_ARTIFACT 0 True", why);
                }
                foreach (object[] options in new object[][] { ["signature:"], ["signature:" + good, "signature:" + good], ["argument:1", "signature:" + good, "argument:1"] })
                    Same((await Stage("crew-v2", options)).Status, "INVALID_ARGUMENT", string.Join(' ', options));
                Same(Show(await app.Inspect(), "images", "candidate"), "0 none", "nothing was loaded");
                // None of that used the operation up. A request that is sent again needs its signature again.
                Reply done = await Stage("crew-v2", "signature:" + good);
                Same($"{done.Status} {done.Get("replayed")}", "OK 0", "signed");
                Same((await Stage("crew-v2")).Status, "INVALID_ARTIFACT", "again without the signature");
                done = await Stage("crew-v2", "signature:" + good);
                Same($"{done.Status} {done.Get("replayed")}", "OK 1", "again");
                await app.Traffic(0, "100");
                await app.Deploy(0, "promote", "Worker");
                Same(Show(await app.Inspect(), "stable", "after_restart"), $"{v2} {v2}", "promoted");
                if (Operator.HasCommand)
                {
                    string key = Path.Combine(work, "key.pem");
                    File.WriteAllText(key, ours.Pem);
                    if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(key, UnixFileMode.UserRead | UnixFileMode.UserWrite);
                    await app.Deploy(2, "stage", "Worker", "--image", app.Image("crew-v3"), "--sha256", v3); // refused before it is sent
                    await app.Deploy(0, "stage", "Worker", "--image", app.Image("crew-v3"), "--sha256", v3, "--sign-with", key);
                    await app.Deploy(0, "abort", "Worker");
                }
                await app.App.Kill();
            });
            async Task Begins(string? trust, string version, string restart)
            {
                await Run(trust, async app =>
                {
                    Same(await app.Work(), All(version), "the next process");
                    Same((await app.Inspect())["after_restart"], restart, "the next process");
                    Same(app.App.Errors.Contains("actor Worker starts on the program's own version: no trusted key signed the stored one"), restart == "host", "report");
                    await app.App.Finish();
                });
            }
            await Begins(one, "v2", v2);
            await Begins(both, "v2", v2);
            await Begins(others, "v1", "host");
            await Begins(null, "v2", v2);
            await Begins(one, "v2", v2); // a start without keys keeps the signature
            // Someone who can write to the store still cannot bring in an image.
            string record = Path.Combine(store, "Worker.record"), signed = File.ReadAllText(record);
            Same(Regex.IsMatch(signed, "\nsignature\t[0-9a-f]{128}\noperation\t[0-9]+:[0-9]+\tpromote\t[0-9]+\nend\n$"), true, "the record has the signature");
            File.Copy(other.Image("crew-v3"), Path.Combine(store, v3 + ".image"));
            foreach (string text in new[] { signed.Replace(v2, v3), Regex.Replace(signed.Replace(v2, v3), "signature.*\n", "") })
            {
                File.WriteAllText(record, text);
                await Begins(one, "v1", "host");
            }
            await Begins(null, "v3", v3);

            // A process that cannot check a signature does not take it.
            var (elsewhere, first) = await other.Issue("Worker");
            Same((await other.Inspect())["trusted_keys"], "0", "no keys");
            Reply unchecked_ = await other.Ask("stage", "Worker", elsewhere, first, "1", v2, other.Image("crew-v2"), "signature:" + ours.Sign(v2));
            Same($"{unchecked_.Status} {unchecked_.Get("ran")} {(await other.Inspect())["images"]}", "INVALID_ARGUMENT 0 0", "no keys");

            // No check, no start.
            string open = Trust("open", ours.Line("ours")), socket = Path.Combine(Path.GetDirectoryName(other.Socket)!, "other");
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(open, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupWrite);
            string[] many = [.. Enumerable.Range(0, 17).Select(at => ours.Line("k" + at))];
            Trust("16", many[..16]);
            foreach (var (path, why) in new[] { (Trust("4", ours.Line("ours"), "hello"), "line 2 is not one"), (Trust("5", "# nobody"), "has no key"), (Path.Combine(work, "none"), "is not a file"), (work, "is not a file"),
                (open, "can be written by"), (Trust("17", many), "line 17 is one too many"), (Trust("6", ours.Line("ours") + "\r"), "line 1 is not one"), (Trust("7", ours.Line("x")[..^2]), "line 1 is not one") })
                if (!(await App.FailedStart(other.Image("crew"), socket, trust: path)).Contains(why, StringComparison.Ordinal)) throw new Failed($"no reason for {path}: {why}");
            await Run(Path.Combine(work, "16"), async app => { Same((await app.Inspect())["trusted_keys"], "16", "sixteen keys"); await app.App.Finish(); });
            await other.App.Finish();
        }
        finally { Directory.Delete(work, recursive: true); }
    }

    private static async Task ReleasesASource(Operator app)
    {
        string Source(string name) => Path.GetFullPath(Path.Combine(app.Image(name), "..", "..", "source", name, "program.atto"));
        async Task<string> Command(int code, params string[] rest)
        {
            var (actual, text) = await Operator.Run([.. rest, "--compiler", "atto-net", "--socket", app.Socket]);
            Same(actual, code, $"{string.Join(' ', rest)}\n{text}\nexit status");
            return text;
        }
        Same(await app.Work(), All("v1"), "before");
        string text = await Command(0, "changed", "--source", Source("crew-v2"));
        Same(text.Contains("changed\tWorker") && text.Contains("main\tunchanged"), true, text);
        await Command(0, "release", "--from", Source("crew"), "--source", Source("crew-v2"));
        Same(await app.Work(), All("v2"), "after");
        text = await Command(0, "changed", "--source", Source("crew-v2"));
        Same(text.Contains("unchanged\tWorker") && text.Contains("unchanged\tLate"), true, text);
        // The way back is a release of the old source. Nothing else is left to do after it.
        await Command(0, "release", "--from", Source("crew-v2"), "--source", Source("crew"));
        Same(await app.Work(), All("v1"), "back");
        await app.App.Finish();
    }

    // Always what the compiler prints for the source that the version was built from.
    private static async Task TellsItsCode(Operator app, string program, string next, string changing, string other)
    {
        string Printed(string name, string of) => File.ReadLines(Path.GetFullPath(Path.Combine(app.Image(name), "..", "..", name + ".code")))
            .Single(line => line.StartsWith(of + "\t", StringComparison.Ordinal))[(of.Length + 1)..];
        string main = Printed(program, "main"), before = Printed(program, "actor\t" + changing), after = Printed(next, "actor\t" + changing), kept = Printed(program, "actor\t" + other);
        Same(before == after, false, "the new version has other code");
        async Task Is(string changed, string what)
        {
            Same((await app.Ask("inspect")).Get("main_code"), main, what + ": main");
            Same(Show(await app.Inspect(changing), "stable_code", "candidate_code"), changed, what);
            Same(Show(await app.Inspect(other), "stable_code", "candidate_code"), kept + " -", what + ": another type");
            Same((await app.Inspect("Broken")).ContainsKey("stable_code"), false, what + ": a target that cannot tell");
        }
        await Is(before + " -", "at the start");
        await app.Stage(0, next, changing);
        await Is($"{before} {after}", "staged");
        await app.Deploy(0, "rollback", changing);
        await app.Deploy(0, "abort", changing);
        await Is(before + " -", "given up");
        await app.Stage(0, next, changing);
        await app.Traffic(0, "100", changing);
        await app.Deploy(0, "promote", changing);
        await Is(after + " -", "promoted");
        await app.App.Kill();
    }

    internal static readonly (string Name, string Program, int Drain, Func<Operator, Task> Run)[] Each =
    [
        ("a process tells which code it runs", "crew", 30000, app => TellsItsCode(app, "crew", "crew-built", "Worker", "Late")),
        ("a server tells which code it runs", "web", 30000, app => TellsItsCode(app, "web", "web-v2", "Counter", "Solo")),
        // ATTO_NET names the compiler that atto-deploy runs.
        .. Operator.HasCommand && Environment.GetEnvironmentVariable("ATTO_NET") is { Length: > 0 } ? new (string, string, int, Func<Operator, Task>)[] { ("a release builds the new source", "crew", 30000, ReleasesASource) } : [],
        ("only signed versions are taken", "crew", 30000, SignedOnly),
        .. Operator.HasCommand ? new (string, string, int, Func<Operator, Task>)[] { ("a process that restarts in the middle of a canary takes the version back from all", "crew", 30000, RestartInCanary) } : [],
        .. Crash is null ? [] : new (string, string, int, Func<Operator, Task>)[] { ("no crash while the store is written loses a version", "crew", 30000, other => Crashes(other, Crash)) },
        ("promoted versions survive a restart", "crew", 30000, other => WithStore(async (store, start) =>
        {
            const int soon = 50;
            string state = other.Digests("crew-state"), plain = other.Digests("crew-v2"), last = other.Digests("crew-state4");
            await start("crew", soon, async app =>
            {
                Same((await app.Inspect())["after_restart"], "host", "before");
                await Replace(app, "crew-state");
                Same(Show(await app.Inspect(), "stable", "after_restart", "unconfirmed_starts"), $"{state} {state} -", "promoted");
                await Replace(app, "crew-v2", "Late");
                await app.Stage(0, "crew-state4"); // never promoted
                await app.Traffic(0, "100");
                Same(await app.Work(), All("v4"), "a version without promotion");
                Kept(store, state, plain, last);
                await app.App.Kill();
            });
            await start("crew", soon, async app =>
            {
                // No actor of Late exists for a while, and its version stays all the same.
                Same(await app.Work(), All("v2"), "after a crash");
                await app.Until("the start is not confirmed", async () => !(await app.Inspect("Late")).ContainsKey("unconfirmed_starts"));
                Same(Show(await app.Inspect("Late"), "members", "stable", "after_restart"), $"0 {plain} {plain}", "Late");
                Same(Show(await app.Inspect(), "stable", "candidate", "after_restart"), $"{state} none {state}", "Worker");
                await app.Until("the copy of the staged version stays", async () => { await app.Inspect(); return !Stored(store, ".image").Contains(last); });
                app.App.Send("late"); await app.App.Line("v2 late 8");
                app.App.Send("new"); await app.App.Line("v2 worker 8 job 1");
                // Another version goes on top of the stored one.
                await app.Stage(0, "crew-state4");
                Task ended = app.Worker(0, "canary", Quick);
                while (!ended.IsCompleted) await app.Work();
                await ended;
                Same(Show(await app.Inspect(), "stable", "after_restart"), $"{last} {last}", "after the canary");
                await app.App.Finish();
            });
            for (int i = 0; i < 4; i++)
                await start("crew", 600_000, async app =>
                {
                    Same(await app.Work(), All("v4"), "a program that returns 0 has started well");
                    await app.App.Finish();
                });
            Kept(store, plain, last);
            // An ordinary release replaces what was deployed to the one before it, and that does not come back.
            await start("crew-v3", soon, async app =>
            {
                Same(await app.Work(), All("v3"), "release");
                Same((await app.Inspect())["after_restart"], "host", "release");
                Kept(store);
                await app.App.Finish();
            });
            await start("crew", soon, async app => { Same(await app.Work(), All("v1"), "the earlier release"); await app.App.Finish(); });
            await other.App.Finish();
        }, other.Image)),
        ("the receipt of the last promotion survives a restart", "crew", 30000, other => WithStore(async (store, start) =>
        {
            string second = other.Digests("crew-v2"), third = other.Digests("crew-v3"), epoch = "";
            (string Space, string Sequence) traffic = ("", ""), promote = ("", ""), canary = ("", "");
            async Task Recalled(Operator app, (string Space, string Sequence) id, string kind, string version, string what)
            {
                Reply kept = await app.Ask("receipt", "Worker", id.Space, id.Sequence);
                Same(string.Join(' ', new[] { "ran", "replayed", "kind", "operation", "result", "before_restart", "stable", "after_restart" }.Select(kept.Get)),
                    $"1 1 {kind} {id.Space}:{id.Sequence} OK 1 {version} {version}", what);
            }
            await start("crew", 50, async app =>
            {
                await app.Stage(0, "crew-v2");
                traffic = await app.Issue("Worker");
                Same((await app.Ask("traffic", "Worker", traffic.Space, traffic.Sequence, (await app.Inspect())["epoch"], 10000)).Status, "OK", "traffic");
                promote = await app.Issue("Worker");
                epoch = (await app.Inspect())["epoch"];
                Reply first = await app.Ask("promote", "Worker", promote.Space, promote.Sequence, epoch);
                Same($"{first.Status} {first.Get("replayed")} {first.Get("before_restart") ?? "-"}", "OK 0 -", "promote");
                await app.App.Kill();
            });
            // Confirming a start writes the record again, and keeps the operation.
            for (int i = 1; i <= 2; i++)
                await start("crew", 50, async app =>
                {
                    await Recalled(app, promote, "promote", second, "start " + i);
                    await app.Until("the start is not confirmed", async () => !(await app.Inspect()).ContainsKey("unconfirmed_starts"));
                    await Recalled(app, promote, "promote", second, "confirmed " + i);
                    await app.App.Kill();
                });
            await start("crew", 50, async app =>
            {
                string before = (await app.Inspect())["epoch"], next = (long.Parse(epoch) + 1).ToString();
                Same((await app.Ask("promote", "Worker", promote.Space, promote.Sequence, epoch)).Get("replayed"), "1", "sent again");
                foreach (object[] request in new object[][] { ["promote", next], ["abort", epoch], ["traffic", epoch, 0] })
                {
                    Reply refused = await app.Ask([request[0], "Worker", promote.Space, promote.Sequence, .. request[1..]]);
                    Same($"{refused.Status} {refused.Get("ran")}", "OPERATION_CONFLICT 0", "another request: " + request[0]);
                }
                Same((await app.Ask("receipt", "Worker", traffic.Space, traffic.Sequence)).Status, "OUTCOME_UNKNOWN", "traffic is gone with its process");
                Same((await app.Ask("receipt", "Late", promote.Space, promote.Sequence)).Status, "OUTCOME_UNKNOWN", "another actor type");
                Same((await app.Inspect())["epoch"], before, "nothing ran");
                // A canary that promotes takes its place.
                await app.Stage(0, "crew-v3");
                canary = await app.Issue("Worker");
                Same((await app.Ask("canary-start", "Worker", canary.Space, canary.Sequence, (await app.Inspect())["epoch"], "10000", "1,60000,0")).Status, "OK", "canary");
                await app.Until("the canary does not promote", async () => { await app.Work(); return (await app.Inspect())["after_restart"] == third; });
                await app.App.Kill();
            });
            await start("crew", 50, async app =>
            {
                await Recalled(app, canary, "canary-start", third, "after the canary");
                Same((await app.Ask("canary-start", "Worker", canary.Space, canary.Sequence, 1, "10000", "1,60000,0")).Status, "OUTCOME_UNKNOWN", "the canary sent again");
                Same((await app.Ask("receipt", "Worker", promote.Space, promote.Sequence)).Status, "OUTCOME_UNKNOWN", "only the last promotion");
                await app.App.Finish();
            });
            await other.App.Finish();
        }, other.Image)),
        ("a stored version that never starts well is given up", "crew", 30000, other => WithStore(async (store, start) =>
        {
            const int never = 600_000;
            string version = other.Digests("crew-v2");
            await start("crew", never, async app => { await Replace(app, "crew-v2"); await app.App.Kill(); });
            for (int i = 1; i <= 3; i++)
                await start("crew", never, async app =>
                {
                    Same(await app.Work(), All("v2"), "start " + i);
                    Same(Show(await app.Inspect(), "stable", "after_restart", "unconfirmed_starts"), $"{version} {(i < 3 ? version : "host")} {i}", "start " + i);
                    await app.App.Kill();
                });
            await start("crew", 50, async app =>
            {
                Same(await app.Work(), All("v1"), "start 4");
                Same(app.App.Errors.Contains("actor Worker starts on the program's own version: none of its last 3 starts with the stored version was a good one"), true, "report");
                await Task.Delay(300); // this start is good, but not one with the stored version
                Same((await app.Inspect())["after_restart"], "host", "start 4");
                await Replace(app, "crew-v2");
                Same(Show(await app.Inspect(), "after_restart", "unconfirmed_starts"), version + " -", "promoted again");
                // One process for each store, which others leave alone.
                string socket = Path.Combine(Path.GetDirectoryName(app.Socket)!, "other");
                foreach (var (directory, why) in new[] { (store, "another process uses the store"), (Path.Combine(store, "none"), "needs an absolute path"), ("store", "needs an absolute path") })
                    if (!(await App.FailedStart(app.Image("crew"), socket, directory)).Contains(why, StringComparison.Ordinal))
                        throw new Failed("no reason for " + directory);
                await app.App.Kill();
            });
            string[] Damage(string extension, string text)
            {
                string[] files = Directory.GetFiles(store, "*" + extension);
                foreach (string path in files) File.WriteAllText(path, text);
                return files;
            }
            Damage(".image", "damaged");
            await start("crew", never, async app =>
            {
                Same(await app.Work(), All("v1"), "a damaged image");
                Same(app.App.Errors.Contains("actor Worker starts on the program's own version: E_UPGRADE_IMAGE: the file has another SHA-256"), true, "report");
                await app.App.Finish();
            });
            string record = File.ReadAllText(Directory.GetFiles(store, "*.record").Single());
            foreach (string text in new[] { "", "damaged", record + "x", record.Replace("starts\t1", "starts\t01"), record[..^4], record.Replace("record/1", "record/2") })
            {
                Same(Damage(".record", text).Length, 1, "records");
                await start("crew", never, async app =>
                {
                    Same(await app.Work(), All("v1"), "a damaged record");
                    Same(app.App.Errors.Contains("actor Worker starts on the program's own version: the record of its stored version is damaged"), true, "report of " + text);
                    Same((await app.Inspect())["after_restart"], "unknown", "a damaged record");
                    Kept(store, version); // the record might name it
                    await app.App.Finish();
                });
            }
            await start("crew", 50, async app =>
            {
                await Replace(app, "crew-v2");
                Same((await app.Inspect())["after_restart"], version, "a new record");
                await app.App.Finish();
            });
            await start("crew", 50, async app => { Same(await app.Work(), All("v2"), "restored"); await app.App.Finish(); });
            await other.App.Finish();
        }, other.Image)),
        ("a store that cannot be written changes no actor", "crew", 30000, other => WithStore((store, start) => start("crew", 50, async app =>
        {
            await app.Stage(0, "crew-v2");
            await app.Traffic(0, "100");
            void Access(UnixFileMode mode) { if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(store, mode); }
            Access(UnixFileMode.UserRead | UnixFileMode.UserExecute);
            try
            {
                await app.Deploy(0, "promote", "Worker");
                Same(await app.Work(), All("v2"), "promoted all the same");
                Same(Show(await app.Inspect(), "stable", "after_restart"), app.Digests("crew-v2") + " host", "not stored");
                await app.Stage(1, "crew-v3");
                Same(Show(await app.Inspect(), "candidate"), "none", "not staged");
                Same(app.App.Errors.Count(line => line.StartsWith("the promoted version of Worker could not be stored: ", StringComparison.Ordinal)), 1, "reports");
            }
            finally { Access(UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute); }
            Same((await app.Inspect())["after_restart"], app.Digests("crew-v2"), "stored by the next request");
            await app.App.Finish();
            await other.App.Finish();
        }), other.Image)),
        ("the actors of a customer move together", "shop", 30000, async app =>
        {
            string version = app.Digests("shop-v2");
            Same((await app.Inspect("Cart"))["arguments"] + " " + (await app.Inspect("Account"))["arguments"],
                "customer:String,number:int customer:int", "what starts an actor");
            await StageByKey(app, 0, "shop-v2", "Cart", "customer");
            await StageByKey(app, 0, "shop-v2", "Account", "1");
            Same(Show(await app.Inspect("Cart"), "key"), "argument:1", "key");
            int last = Between(version);
            foreach (int share in new[] { 1, 2000, 5000, 8000, 10000, 0, last })
            {
                foreach (string cohort in new[] { "Cart", "Account" }) await app.Traffic(0, Percent(share), cohort);
                Same(await Customers(app), (Split(version, share, true), Split(version, share, false)), "share " + share);
                // The two reserved carts belong to nobody yet.
                int carts = 2 * (Split(version, share, true).Split("v2").Length - 1) + (share == 10000 ? 2 : 0);
                Same(Show(await app.Inspect("Cart"), "members", "on_candidate"), "14 " + carts, "share " + share);
            }
            string[] expected = Split(version, last, true).Split(' ')[..2];
            Same(expected[0] == expected[1], false, "one of the two customers");
            string both = string.Join('|', expected.Zip(Names, (code, name) => $"{code} cart {name} 1").Order(StringComparer.Ordinal));
            int from = app.App.Lines.Length;
            app.App.Send("new");
            await app.Until("no new carts", () => Task.FromResult(Started(app, from).Length == 2));
            Same(string.Join('|', Started(app, from)), both, "new carts");
            from = app.App.Lines.Length;
            await app.App.Finish();
            Same(string.Join('|', Started(app, from)), both, "reserved carts get their version with their customer");
        }),
        ("customers keep their state", "shop", 30000, async app =>
        {
            string version = app.Digests("shop-state");
            await StageByKey(app, 0, "shop-state", "Cart", "1");
            Task ended = app.Deploy(0, "canary", "Cart", "--steps", Percent(Between(version)) + ",100", "--samples", "1", "--step-timeout", "60");
            int asked = 0;
            for (; !ended.IsCompleted; ++asked) await Customers(app, moving: true);
            await ended;
            Same((await Customers(app)).Carts, Split(version, 10000, true), "promoted");
            Same(app.App.Lines.Contains($"v2 cart ann {asked + 1}"), true, "the count went on");
            Same(Show(await app.Inspect("Cart"), "stable", "candidate", "key"), version + " none -", "after");
            await app.App.Finish();
        }),
        ("a key that cannot be used is refused", "shop", 30000, async app =>
        {
            await StageByKey(app, 1, "shop-v2", "Cart", "3"); // it takes two
            string file = app.Image("shop-v2"), version = app.Digests("shop-v2");
            async Task<string> Ask(params string[] key)
            {
                var (space, sequence) = await app.Issue("Cart");
                Reply reply = await app.Ask(["stage", "Cart", space, sequence, 1, version, file, .. key]);
                return reply.Status + " " + reply.Get("ran");
            }
            foreach (string key in new[] { "argument:0", "argument:", "argument:x", "argument:-1", "argument:18446744073709551616", "address", "", "1" })
                Same(await Ask(key), "INVALID_ARGUMENT 0", key);
            Same(await Ask("argument:18446744073709551615"), "INVALID_ARGUMENT 1", "a position that does not exist");
            Same((await app.Inspect("Cart"))["candidate"], "none", "after");
            var (space, sequence) = await app.Issue("Cart");
            async Task<string> Again(params string[] key)
            {
                Reply reply = await app.Ask(["stage", "Cart", space, sequence, 1, version, file, .. key]);
                return reply.Status + " " + reply.Get("replayed");
            }
            Same(await Again("argument:2"), "OK 0", "first");
            Same(await Again("argument:2"), "OK 1", "again");
            Same((await Again("argument:1")).Split(' ')[0] + (await Again()).Split(' ')[0], "OPERATION_CONFLICTOPERATION_CONFLICT", "another key");
            Same((await app.Inspect("Cart"))["key"], "argument:2", "key");
            await app.Deploy(0, "abort", "Cart");
            // Without a key each cart is chosen by itself again.
            await app.Stage(0, "shop-v2", "Cart");
            Same(Show(await app.Inspect("Cart"), "key"), "-", "no key");
            await app.Traffic(0, "100", "Cart");
            Same((await Customers(app)).Carts, Split(version, 10000, true), "all");
            await app.App.Finish();
        }),
        ("every process chooses the same customers", "shop", 30000, async app =>
        {
            string version = app.Digests("shop-v2");
            await using Operator other = await Operator.StartAsync("shop", app.Image);
            int share = Between(version);
            foreach (Operator each in new[] { app, other })
            {
                await StageByKey(each, 0, "shop-v2", "Cart", "1");
                await each.Traffic(0, Percent(share), "Cart");
                Same((await Customers(each)).Carts, Split(version, share, true), "customers");
                await each.App.Finish();
            }
        }),
        ("a version is staged, tried, taken back and promoted", "crew", 30000, async app =>
        {
            Same(Show(await app.Inspect(), "actor_type", "members", "on_candidate", "stable", "candidate", "images", "epoch"), "Worker 8 0 host none 0 1", "before");
            Same(await app.Work(), All("v1"), "before");
            await app.Stage(0, "crew-v2");
            Same((await app.Inspect())["candidate"], app.Digests("crew-v2"), "candidate");
            Same(await app.Work(), All("v1"), "staging moves nobody");
            await app.Worker(1, "promote");
            await app.Stage(1, "crew-v3");
            await app.Traffic(0, "50");
            var half = await app.Inspect();
            Same(half["candidate_bps"], "5000", "share");
            Same((await app.Work()).Split("v2").Length - 1, int.Parse(half["on_candidate"]), "workers on version 2");
            await app.Worker(0, "rollback");
            Same(await app.Work(), All("v1"), "rollback");
            await app.Traffic(0, "100");
            Same(await app.Work(), All("v2"), "all");
            await app.Worker(1, "abort");
            await app.Worker(0, "promote");
            Same(Show(await app.Inspect(), "stable", "candidate", "on_candidate", "stable_unhealthy", "after_restart"), app.Digests("crew-v2") + " none 0 0 host", "after");
            Same(await app.Work(), All("v2"), "promoted");
            app.App.Send("new"); await app.App.Line("v2 worker 8 job 1");
            // The next version replaces it, and nothing keeps the old one loaded.
            await app.Stage(0, "crew-v3");
            await app.Traffic(0, "100");
            await app.Worker(0, "promote");
            Same(await app.Work(), All("v3"), "version 3");
            await app.Until("the old version stays loaded", async () => (await app.Inspect())["images"] == "1");
            await app.Until("the code of the old version stays in memory", async () => await app.App.Ask("contexts") == "1");
            await app.App.Finish();
        }),
        ("types are deployed one by one", "crew", 30000, async app =>
        {
            await app.Stage(0, "crew-v2", "Late");
            await app.Traffic(0, "100", "Late");
            await app.Deploy(0, "promote", "Late");
            Same((await app.Inspect("Late"))["stable"], app.Digests("crew-v2"), "no actor of this type exists yet");
            await Task.Delay(200); // the endpoint unloads what nobody uses
            app.App.Send("late"); await app.App.Line("v2 late 8");
            Same(await app.Work(), All("v1"), "the other type");
            Same((await app.Inspect())["stable"], "host", "the other type");
            await app.App.Finish();
        }),
        ("state moves with the version and back", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-state");
            await app.Traffic(0, "100");
            Same(await app.Work(), All("v2"), "upgrade");
            await app.Worker(0, "rollback");
            Same(await app.Work(), All("v1"), "way back");
            await app.Worker(0, "abort");
            await app.Stage(0, "crew-one-way");
            await app.Traffic(1, "50");
            await app.Worker(1, "canary", Quick);
            await app.Traffic(0, "100");
            Same(await app.Work(), All("v2"), "one way");
            await app.Worker(1, "rollback");
            await app.Worker(0, "promote");
            Same(await app.Work(), All("v2"), "promoted");
            await app.App.Finish();
        }),
        ("a canary promotes a good version", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-v2");
            Task ended = app.Worker(0, "canary", Quick);
            while (!ended.IsCompleted) await app.Work();
            await ended;
            Same(Show(await app.Inspect(), "stable", "candidate", "canary", "canary_step", "canary_failures"), app.Digests("crew-v2") + " none promoted 2/2 0", "after");
            Same(await app.Work(), All("v2"), "promoted");
            await app.App.Finish();
        }),
        ("a canary takes a bad version back", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-panics");
            Task ended = app.Worker(1, "canary", "--steps", "100", "--samples", "1000", "--step-timeout", "60");
            await app.Until("the canary has not started", async () => (await app.Inspect()).GetValueOrDefault("canary") == "running");
            await app.Deploy(1, "traffic", "Worker", "--percent", "0", "--epoch", "1");
            app.App.Send("all"); app.Skip();
            await ended;
            Same(Show(await app.Inspect(), "stable", "candidate", "canary", "candidate_bps"), "host none rolled-back 0", "after");
            app.App.Send("new"); await app.App.Line("v1 worker 8 job 1");
            await app.Until("the bad version stays loaded", async () => (await app.Inspect())["images"] == "0");
            // The next version starts from a clean record, and a stopped canary drops it.
            await app.Stage(0, "crew-v2");
            await app.Worker(0, "canary", "--steps", "100", "--samples", "1000", "--step-timeout", "60", "--wait", "0");
            await app.Worker(0, "rollback");
            Same((await app.Inspect())["candidate"], "none", "a stopped canary");
            // Too little mail before the time is over is not health.
            await app.Stage(0, "crew-v2");
            await app.Worker(1, "canary", "--steps", "100", "--samples", "1", "--step-timeout", "1");
            await app.App.Finish();
        }),
        ("a failed migration ends a canary", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-fails");
            await app.Worker(1, "canary", "--steps", "100", "--samples", "1000", "--step-timeout", "60");
            Same((await app.Inspect())["canary_failures"] == "0", false, "nothing failed");
            Same(await app.Work(), All("v1"), "after");
            await app.App.Finish();
        }),
        ("a held canary waits for its controller", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-v2");
            async Task Start(string limits)
            {
                var (space, sequence) = await app.Issue("Worker");
                Same((await app.Ask("canary-start", "Worker", space, sequence, (await app.Inspect())["epoch"], "10000", limits)).Status, "OK", "start");
            }
            async Task<string> Continue(string epoch)
            {
                var (space, sequence) = await app.Issue("Worker");
                return (await app.Ask("canary-continue", "Worker", space, sequence, epoch)).Status;
            }
            await Start("8,60000,0,held");
            string step = (await app.Inspect())["epoch"];
            Same(Show(await app.Inspect(), "canary", "canary_waiting"), "running 0", "before its samples");
            Same(await Continue(step), "BUSY", "a step that has not passed");
            await app.Work();
            await app.Until("the step does not pass", async () => (await app.Inspect())["canary_waiting"] == "1");
            await Task.Delay(300);
            Same((await app.Inspect())["canary"], "running", "without its controller");
            Same(await Continue("1"), "STALE_EPOCH", "another step");
            Same(await Continue(step), "OK", "release");
            await app.Until("it is not promoted", async () => (await app.Inspect())["canary"] == "promoted");
            Same(await Continue(step), "NO_CANDIDATE", "a canary that is over");
            // Nobody releases this one.
            await app.Stage(0, "crew-v3");
            await Start("8,1500,0,held");
            Same(await app.Work(), All("v3"), "the second canary");
            await app.Until("it is not taken back", async () => (await app.Inspect())["canary"] == "rolled-back");
            Same(await app.Work(), All("v2"), "after");
            await app.App.Finish();
        }),
        ("faulty actors are reported", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-fails");
            await app.Traffic(0, "100");
            await app.Until("no failed migration is reported", async () => (await app.Inspect())["candidate_unhealthy"] == "8");
            Same(await app.Work(), All("v1"), "they keep their old code");
            await app.Worker(0, "rollback");
            await app.Worker(0, "abort");
            Same((await app.Inspect())["stable_unhealthy"], "0", "after");
            await app.App.Finish();
        }),
        ("all chosen actors move, or none", "crew", 30000, async app =>
        {
            await app.Work();
            await app.Stage(0, "crew-fails");
            await app.Traffic(0, "100");
            await app.Until("no failed migration is reported", async () => (await app.Inspect())["candidate_unhealthy"] == "8");
            await app.Worker(0, "promote");
            app.App.Send("new"); await app.App.Line("v2 worker 8 job 1");
            await app.Until("the old workers moved", async () => (await app.Inspect())["stable_unhealthy"] == "8");
            // Only the new worker could take this version.
            await app.Stage(0, "crew-after");
            await app.Traffic(1, "100");
            Same(Show(await app.Inspect(), "candidate_bps", "on_candidate"), "0 0", "after");
            Same(await app.Work(), All("v1"), "after");
            await app.App.Finish();
        }),
        ("what cannot be done is refused", "crew", 30000, async app =>
        {
            await app.Stage(1, "crew-v2", sha256: app.Digests("crew-v3"));
            await app.Stage(1, "crew-other");
            await app.Worker(1, "promote");
            await app.Worker(1, "abort");
            await app.Traffic(1, "10");
            await app.Stage(1, "crew-no-late", "Late");
            await app.Stage(0, "crew-v2");
            await app.Deploy(1, "traffic", "Worker", "--percent", "10", "--epoch", "7");
            Same(Show(await app.Inspect(), "stable", "candidate_bps", "epoch", "images"), "host 0 1 1", "refused versions are not kept");
            var (space, sequence) = await app.Issue("Late");
            string path = Path.GetTempFileName();
            Reply refused = await app.Ask("stage", "Late", space, sequence, 1, Operator.Digest(path), path);
            File.Delete(path);
            Same(refused.Status + " " + refused.Get("ran"), "INVALID_ARTIFACT 0", "an empty file");
            Same(await app.Work(), All("v1"), "after");
            await app.App.Finish();
        }),
        ("an operation runs once", "crew", 30000, async app =>
        {
            await app.Stage(0, "crew-v2");
            var (space, sequence) = await app.Issue("Worker");
            Same((await app.Ask("receipt", "Worker", space, sequence)).Status, "OUTCOME_UNKNOWN", "before");
            // This reply is lost: nobody reads it.
            using (await app.Connect($"atto-deploy-control/1\ttraffic\tWorker\t{space}\t{sequence}\t1\t10000\n"))
                await app.Until("the change has not run", async () => (await app.Ask("receipt", "Worker", space, sequence)).Status == "OK");
            Reply again = await app.Ask("traffic", "Worker", space, sequence, 1, 10000);
            Same($"{again.Status} {again.Get("ran")} {again.Get("replayed")} {again.Get("moved_to_candidate")} {again.Get("epoch")}", "OK 1 1 8 2", "again");
            Same((await app.Ask("traffic", "Worker", space, sequence, 1, 0)).Status, "OPERATION_CONFLICT", "another request");
            Same((await app.Ask("traffic", "Worker", space, 999, 1, 0)).Status, "INVALID_ARGUMENT", "an ID that was never issued");
            Same((await app.Ask("traffic", "Late", space, sequence, 1, 0)).Status, "OUTCOME_UNKNOWN", "the ID of another cohort");
            // A resent stage loads nothing. Later operations push its receipt out.
            await app.Worker(0, "promote");
            (space, sequence) = await app.Issue("Worker");
            string path = Path.GetTempFileName(), sha256 = app.Digests("crew-v3");
            File.Copy(app.Image("crew-v3"), path, overwrite: true);
            Same((await app.Ask("stage", "Worker", space, sequence, 3, sha256, path)).Status, "OK", "stage");
            File.Delete(path);
            Same((await app.Ask("stage", "Worker", space, sequence, 3, sha256, path)).Get("replayed"), "1", "stage again");
            for (int i = 0; i < 32; i++) await app.Traffic(0, "0");
            Same((await app.Ask("stage", "Worker", space, sequence, 3, sha256, path)).Status, "RECEIPT_EXPIRED", "much later");
            Same(await app.Work(), All("v2"), "after");
            await app.App.Finish();
        }),
        ("a silent client holds nothing up", "crew", 30000, async app =>
        {
            using Socket silent = await app.Connect("atto-deploy-control/1\tinsp");
            await Task.Delay(100);
            var clock = Stopwatch.StartNew();
            for (int i = 0; i < 20; i++) await app.Work();
            Same((await app.Inspect())["members"], "8", "the next client is served when the first has had its time");
            if (clock.Elapsed > TimeSpan.FromSeconds(30)) throw new Failed("the program waited");
            foreach (string bad in new[] { "\n", "GET / HTTP/1.1\r\n\r\n", "atto-deploy-control/1\tinspect\nx\n", "atto-deploy-control/1\tins\0pect\n", "atto-deploy-control/1\tinspect\t\n",
                "atto-deploy-control/1\treceipt\tWorker\t1\t0\n", "atto-deploy-control/1\ttraffic\tWorker\t1\t1\t1\t10001\n", "atto-deploy-control/1\ttraffic\tWorker\t1\t1\t-1\t0\n",
                "atto-deploy-control/1\tissue\tNobody\n", "atto-deploy-control/1\tissue\tWork\xFF\n", new string('x', 5000), "atto-deploy-control/1" + new string('\t', 20) + "\n" })
                if ((await app.Raw(bad, end: true)).Contains("\tOK\n", StringComparison.Ordinal)) throw new Failed("accepted: " + bad[..Math.Min(40, bad.Length)]);
            // One after the other they would take 12 seconds.
            var last = new List<Socket>();
            for (int i = 0; i < 6; i++) last.Add(await app.Connect("atto"));
            await Task.Delay(100);
            clock.Restart();
            await app.App.Finish();
            last.ForEach(client => client.Dispose());
            if (clock.Elapsed > TimeSpan.FromSeconds(8)) throw new Failed("the exit waited for a client");
            Same(File.Exists(app.Socket), false, "the socket file is left");
        }),
        ("new and reserved actors start on the routed version", "shop", 30000, async app =>
        {
            foreach (string cohort in new[] { "Cart", "Account" }) { await app.Stage(0, "shop-v2", cohort); await app.Traffic(0, "100", cohort); }
            Same(Show(await app.Inspect("Cart"), "members", "on_candidate", "candidate_unhealthy"), "14 14 0", "carts");
            app.App.Send("new");
            await app.App.Line("v2 cart ann 1"); await app.App.Line("v2 cart bob 1");
            // The first message of a cart that has lived since the start.
            app.App.Send("all");
            await app.App.Line("v2 cart chloé 1", 2); await app.App.Line("v2 account -1"); await app.App.Line("v2 account 9223372036854775807");
            await app.App.Finish();
            Same(app.App.Lines.Count(line => line == "v2 cart ann 1"), 4, "the reserved cart has its arguments and its mail");
            Same(app.App.Lines.Count(line => line == "v2 opens a cart"), 4, "new carts");
            Same(app.App.Lines.Count(line => line.StartsWith("v1", StringComparison.Ordinal)), 12, "version 1 ran after the start");
        }),
        ("a switch that still waits is called off", "store1", 30000, async app =>
        {
            await app.Stage(0, "store2", "Store");
            app.App.Send("long"); await app.App.Line("v1 waits");
            await app.Traffic(0, "100", "Store");
            Same(Show(await app.Inspect("Store"), "on_candidate", "candidate_unhealthy"), "1 0", "while it waits");
            app.App.Send("add");
            await app.Deploy(0, "rollback", "Store");
            await app.App.Line("v1 none 1 shut added1");
            Same(app.App.Lines.Contains("v1 wakes"), false, "the message waited for the receive");
            // And once more, now until it is made.
            await app.Traffic(0, "100", "Store");
            app.App.Send("show");
            await app.App.Line("v2 none+ 1010 shut loud1 added1 new 40");
            await app.App.Finish();
        }),
        ("an actor that does not finish in time keeps its code", "store1", 300, async app =>
        {
            app.App.Send("long"); await app.App.Line("v1 waits");
            await app.Stage(0, "store2", "Store");
            await app.Deploy(1, "canary", "Store", "--steps", "100", "--samples", "1", "--step-timeout", "60");
            await app.Until("no report", () => Task.FromResult(app.App.Errors.Any(line => line.StartsWith("actor Store kept its code: ", StringComparison.Ordinal))));
            app.App.Send("add");
            await app.App.Until("the message is lost", () => app.App.Lines.Any(line => line is "v1 none 1 shut added1" or "v1 none 101 shut added1"));
            await app.App.Finish();
        }),
        ("the processes of a service are found by its name", "crew", 30000, async first =>
        {
            string directory = Path.Combine(Path.GetDirectoryName(first.Socket)!, "services"), program = first.Image("crew");
            string SocketOf(App app) => Path.Combine(directory, "shop", app.Id + ".sock");
            string[] Sockets() => [.. Directory.GetFiles(Path.Combine(directory, "shop"), "*.sock").Order(StringComparer.Ordinal)];
            async Task<App> Start()
            {
                App app = await App.StartAsync(program, "service:shop:" + directory, 30000);
                await app.Line("ready");
                return app;
            }
            var apps = new List<App>(await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Start())));
            try
            {
                void Known(string what) => Same(string.Join(' ', Sockets()), string.Join(' ', apps.Select(SocketOf).Order(StringComparer.Ordinal)), what);
                Known("started at the same time");
                foreach (App app in apps) Same((await new Operator(app, SocketOf(app), first.Image).Inspect())["members"], "8", "each of them answers");
                await apps[0].Finish();
                await apps[1].Kill();
                string left = SocketOf(apps[1]);
                Same(Sockets().Length, 3, "the killed one leaves its socket, the other does not");
                await apps[0].DisposeAsync(); await apps[1].DisposeAsync();
                apps.RemoveRange(0, 2);
                // Not ours to remove: no process has this number, but it is no socket.
                string note = Path.Combine(directory, "shop", "999999999.sock");
                File.WriteAllText(note, "mine");
                apps.Add(await Start());
                Same(File.Exists(left), false, "the next one removes it");
                Same(File.ReadAllText(note), "mine", "another file");
                File.Delete(note);
                Known("after the next start");
                if (Operator.Found is { } command)
                {
                    string[] stage = ["stage", "--cohort", "Worker", "--image", first.Image("crew-v2"), "--sha256", first.Digests("crew-v2"), "--expect", "3"];
                    foreach (string[] arguments in new[] { stage, ["traffic", "--cohort", "Worker", "--percent", "100"], ["promote", "--cohort", "Worker"] })
                        await command(directory, [arguments[0], "--service", "shop", .. arguments[1..]]);
                    foreach (App app in apps) Same(await new Operator(app, SocketOf(app), first.Image).Work(), All("v2"), "one command for all");
                }
                foreach (App app in apps) await app.Finish();
                Same(Sockets().Length, 0, "all have ended");
            }
            finally { foreach (App app in apps) await app.DisposeAsync(); }
            foreach (string name in new[] { "", "Shop", "-shop", ".", "a/b", "a b", new string('a', 49) })
                if (!(await App.FailedStart(program, $"service:{name}:{directory}")).Contains("a service name has", StringComparison.Ordinal)) throw new Failed("name " + name);
            string open = Directory.CreateDirectory(Path.Combine(directory, "open")).FullName;
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(open, (UnixFileMode)0x1E8); // 0750
            Directory.CreateSymbolicLink(Path.Combine(directory, "link"), Path.Combine(directory, "shop"));
            foreach (string control in new[] { "service:shop:" + open, "service:open:" + directory, "service:link:" + directory, "service:shop:relative", "service:shop:" + Path.Combine(directory, new string('x', 100)) })
                if (!(await App.FailedStart(program, control)).Contains("needs a directory that only this user can enter", StringComparison.Ordinal)) throw new Failed(control);
            await first.App.Finish();
        }),
        ("a socket that cannot be used stops the start", "crew", 30000, async app =>
        {
            string directory = Path.GetDirectoryName(app.Socket)!, other = Directory.CreateDirectory(Path.Combine(directory, "open")).FullName;
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(other, (UnixFileMode)0x1E8); // 0750
            string file = Path.Combine(directory, "file");
            File.WriteAllText(file, "mine");
            foreach (string path in new[] { app.Socket, "relative", Path.Combine(other, "ctl"), Path.Combine(directory, "missing", "ctl"), file, Path.Combine(directory, new string('x', 120)) })
            {
                string errors = await App.FailedStart(app.Image("crew"), path);
                if (!errors.Contains("the actor control socket needs", StringComparison.Ordinal)) throw new Failed($"{path}: {errors}");
            }
            Same(File.ReadAllText(file), "mine", "a file in the way");
            // A process that is only slow refuses connections too, once enough of them wait.
            string slow = Path.Combine(directory, "slow");
            using (File.OpenHandle(slow + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
            using (var listener = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified))
            {
                listener.Bind(new UnixDomainSocketEndPoint(slow));
                listener.Listen(1);
                var waiting = new List<Socket>();
                bool refused = false;
                for (int i = 0; i < 40 && !refused; i++)
                {
                    waiting.Add(new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified) { Blocking = false });
                    try { waiting[^1].Connect(new UnixDomainSocketEndPoint(slow)); } catch (SocketException) { refused = true; }
                }
                Same(refused, true, "its queue is full");
                string errors = await App.FailedStart(app.Image("crew"), slow);
                if (!errors.Contains("the actor control socket needs", StringComparison.Ordinal) || !File.Exists(slow)) throw new Failed("a slow process: " + errors);
                waiting.ForEach(socket => socket.Dispose());
            }
            // A killed process leaves its socket, and the next one replaces it.
            await app.App.Kill();
            Same(File.Exists(app.Socket), true, "a killed process leaves its socket");
            await using var next = new Operator(await App.StartAsync(app.Image("crew"), app.Socket, 30000), app.Socket, app.Image);
            Same((await next.Inspect())["members"], "8", "the next process");
            await next.App.Finish();
        })
    ];
}

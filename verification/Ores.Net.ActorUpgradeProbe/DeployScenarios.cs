// What `atto-deploy` does to the live actors of a running program. The same
// scenarios run with the real command if ATTO_DEPLOY names it. Otherwise
// Operator speaks the protocol itself, as the command would.
using System.Diagnostics;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

internal sealed record Reply(int Code, string Status, IReadOnlyList<(string Key, string Value)> Fields)
{
    internal string? Get(string key) => Fields.FirstOrDefault(field => field.Key == key).Value;
}

/// <summary>A program with its control socket, and the operator's commands for it.</summary>
internal sealed class Operator(App app, string socket, Func<string, string> image) : IAsyncDisposable
{
    private static readonly string? Command = Environment.GetEnvironmentVariable("ATTO_DEPLOY") is { Length: > 0 } path ? path : null;
    private int _jobs;
    internal App App => app;
    internal string Socket => socket;
    internal static string Digest(string path) => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path)));
    internal string Image(string name) => image(name);
    internal string Digests(string name) => Digest(image(name));

    internal static async Task<Operator> StartAsync(string program, Func<string, string> image, int drain = 30000)
    {
        // A socket path may have 103 bytes, and its directory must be private.
        string socket = Path.Combine(Directory.CreateTempSubdirectory("atto-dep-").FullName, "ctl");
        return new Operator(await App.StartAsync(image(program), socket, drain), socket, image);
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
        if (Command is not null)
        {
            var start = new ProcessStartInfo(Command, [verb, "--socket", socket, "--cohort", cohort, .. options]) { RedirectStandardOutput = true, RedirectStandardError = true };
            using Process run = Process.Start(start)!;
            Task<string> output = run.StandardOutput.ReadToEndAsync(), errors = run.StandardError.ReadToEndAsync();
            await run.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(90));
            (actual, text) = (run.ExitCode, await output + await errors);
        }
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
        object[] request = verb switch
        {
            "stage" => [space, sequence, epoch, Option("sha256")!, Option("image")!],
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

    internal static readonly (string Name, string Program, int Drain, Func<Operator, Task> Run)[] Each =
    [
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
            using Socket last = await app.Connect("atto");
            await Task.Delay(100);
            clock.Restart();
            await app.App.Finish();
            if (clock.Elapsed > TimeSpan.FromSeconds(1.5)) throw new Failed("the exit waited for a client");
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
            app.App.Send("add"); await app.App.Line("v1 none 1 shut added1");
            await app.App.Finish();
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
            // A killed process leaves its socket, and the next one replaces it.
            await app.App.Kill();
            Same(File.Exists(app.Socket), true, "a killed process leaves its socket");
            await using var next = new Operator(await App.StartAsync(app.Image("crew"), app.Socket, 30000), app.Socket, app.Image);
            Same((await next.Inspect())["members"], "8", "the next process");
            await next.App.Finish();
        })
    ];
}

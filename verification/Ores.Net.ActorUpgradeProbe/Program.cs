// Upgrades live general actors of a running program to other compiled versions.
//
//   Ores.Net.ActorUpgradeProbe IMAGES [NAME]  runs every scenario, or those with this name
//   Ores.Net.ActorUpgradeProbe pause IMAGES ROUNDS   measures how long an upgrade takes, see Pause.cs
//   Ores.Net.ActorUpgradeProbe child PROGRAM SOCKET [CONTROL_SOCKET DRAIN_MS [STORE CONFIRM_MS]]
//     PROBE_TRUSTED_KEYS names the file with the keys that may sign images, and
//     PROBE_DRAIN_POLICY is "cancel" if actors that are late give way.
//
// The child runs one compiled program. The program owns stdin and stdout, so the
// scenario talks to its operator over a socket.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;
using System.Security.Cryptography;
using Ores.Net.Runtime.Deploy;
using Ores.Net.Runtime.Http;

if (args is ["child", var guest, var socket, .. { Length: 0 or 2 or 4 } control])
    return await Child.RunAsync(guest, socket, control.FirstOrDefault(), control.Length == 0 ? 0 : int.Parse(control[1]),
        control.Length == 4 ? control[2] : null, control.Length == 4 ? int.Parse(control[3]) : 1);
if (args is ["pause", var measured, var rounds]) return await Pause.RunAsync(Path.GetFullPath(measured), int.Parse(rounds));
if (args is not [var images, .. { Length: <= 1 } name]) { Console.Error.WriteLine("usage: Ores.Net.ActorUpgradeProbe IMAGES [NAME]"); return 2; }
return await Scenarios.RunAsync(Path.GetFullPath(images), name.FirstOrDefault(""));

internal static class Child
{
    private static readonly ConcurrentDictionary<int, WeakReference> Contexts = new();
    private static readonly ConcurrentDictionary<int, SourceActorImage> Images = new();
    private static int s_last = 1;

    internal static async Task<int> RunAsync(string path, string socket, string? control, int drain, string? store, int confirm)
    {
        Assembly program = Assembly.LoadFrom(path);
        var own = (IReadOnlyList<SourceActorVersion>)program.GetType("Oreslang.Generated.ProgramActors")!.GetProperty("Versions")!.GetValue(null)!;
        var http = program.GetType("Oreslang.Generated.ProgramActors")!.GetProperty("HttpVersions")?.GetValue(null) as IReadOnlyList<SourceHttpVersion> ?? [];
        var run = (Func<Task<long>>)program.GetType("Oreslang.Generated.NominalProgram")!.GetMethod("RunAsync")!.CreateDelegate(typeof(Func<Task<long>>));
        // A path, or "service:NAME:DIRECTORY".
        string[] service = control is not null && control.StartsWith("service:", StringComparison.Ordinal) ? control.Split(':', 3) : [];
        if (service.Length != 0) Environment.SetEnvironmentVariable("ATTO_DEPLOY_DIR", service[2]);
        TimeSpan limit = TimeSpan.FromMilliseconds(drain);
        var policy = Environment.GetEnvironmentVariable("PROBE_DRAIN_POLICY") == "cancel" ? AttoDeployDrainV1.Cancel : AttoDeployDrainV1.Default;
        var actorOperator = new SourceActorOperator
        {
            Deploy = control is null ? null : service.Length != 0 ? SourceActorDeploy.ForService(service[1], own, SourceActorImage.LoadAsync, limit, http, policy)
                : new SourceActorDeploy(control, own, SourceActorImage.LoadAsync) { Drain = limit, Http = http, DrainPolicy = policy, Store = store, Confirm = TimeSpan.FromMilliseconds(confirm),
                    TrustedKeys = Environment.GetEnvironmentVariable("PROBE_TRUSTED_KEYS") }
        };
        actorOperator.Deploy?.Add("Broken", "Broken", new BrokenTarget());
        _ = Task.Run(() => ServeAsync(socket, actorOperator, own));
        return (int)await actorOperator.RunAsync(run);
    }

    private static async Task ServeAsync(string path, SourceActorOperator actorOperator, IReadOnlyList<SourceActorVersion> own)
    {
        using var client = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        await client.ConnectAsync(new UnixDomainSocketEndPoint(path));
        await using var stream = new NetworkStream(client);
        using var reader = new StreamReader(stream);
        await using var writer = TextWriter.Synchronized(new StreamWriter(stream) { AutoFlush = true });
        while (await reader.ReadLineAsync() is { } line)
        {
            string[] request = line.Split(' ');
            // An upgrade may wait for a receive, so requests overlap.
            _ = Task.Run(async () =>
            {
                string answer;
                try { answer = await AnswerAsync(request[1..], actorOperator, own); }
                catch (Exception failure) { answer = "error " + failure.Message; }
                writer.WriteLine(request[0] + " " + answer);
            });
        }
    }

    private static async Task<string> AnswerAsync(string[] request, SourceActorOperator actorOperator, IReadOnlyList<SourceActorVersion> own)
    {
        switch (request)
        {
            case ["actors"]:
                return string.Join(';', actorOperator.Actors().Select(actor => $"{actor.Id} {actor.Name} {actor.Generation} {actor.Upgrading} {actor.Queued}"));
            case ["load", var sha256, var path]:
                return await LoadAsync(path, sha256);
            case ["publish", var id, var image, var generation, var drain, var late]:
            {
                string name = actorOperator.Actors().First(actor => actor.Id == long.Parse(id)).Name;
                SourceActorVersion version = image == "1" ? own.First(known => known.Name == name) : Images[int.Parse(image)][name];
                var result = await actorOperator.UpgradeAsync(long.Parse(id), version, long.Parse(generation), TimeSpan.FromMilliseconds(int.Parse(drain)), late == "cancel");
                return $"{result.Outcome} {result.Generation} {string.Join("; ", result.Reasons)}".TrimEnd();
            }
            case ["unload", var image]:
                Forget(int.Parse(image));
                return "ok";
            case ["contexts"]: // images whose code is still in memory
                GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
                return AssemblyLoadContext.All.Count(context => context.Name?.StartsWith("atto-actors-", StringComparison.Ordinal) == true).ToString();
            case ["collected", var image]:
                for (int i = 0; i < 20 && Contexts[int.Parse(image)].IsAlive; i++)
                {
                    GC.Collect(); GC.WaitForPendingFinalizers();
                    await Task.Delay(10);
                }
                return Contexts[int.Parse(image)].IsAlive ? "no" : "yes";
            default: return "error unknown request";
        }
    }

    // Not inlined, so that no frame of this program keeps an image alive.
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static async Task<string> LoadAsync(string path, string sha256)
    {
        SourceActorImage image = await SourceActorImage.LoadAsync(path, sha256);
        int number = Interlocked.Increment(ref s_last);
        Images[number] = image;
        Contexts[number] = new WeakReference(AssemblyLoadContext.GetLoadContext(image.Versions.First().Resume.Method.Module.Assembly));
        return number.ToString();
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Forget(int image) { if (Images.TryRemove(image, out var loaded)) loaded.Unload(); }
}

internal sealed class Failed(string message) : Exception(message);

internal sealed class App : IAsyncDisposable
{
    private readonly Process _process;
    private readonly Socket _listener;
    private readonly string _path;
    private StreamWriter _control = null!;
    private readonly List<string> _lines = [], _errors = [];
    private readonly Dictionary<int, TaskCompletionSource<string>> _answers = [];
    private TaskCompletionSource _changed = New();
    private int _next;
    private static TaskCompletionSource New() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    private App(Process process, Socket listener, string path) { _process = process; _listener = listener; _path = path; }

    /// <summary>This program with other arguments. `dotnet probe.dll` and its own launcher both work.</summary>
    internal static string[] Self(params string[] arguments) =>
        [Environment.ProcessPath!, .. Path.GetFileNameWithoutExtension(Environment.ProcessPath!) == "dotnet" ? new[] { typeof(App).Assembly.Location } : [], .. arguments];

    private static ProcessStartInfo Command(params string[] words) =>
        new(words[0], words[1..]) { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true };

    /// <summary>What a program says that does not start with this control socket.</summary>
    internal static async Task<string> FailedStart(string program, string control, string? store = null, string? trust = null)
    {
        string unused = Path.Combine(Path.GetTempPath(), "atto-none");
        ProcessStartInfo start = Command(Self(["child", program, unused, control, "0", .. store is null ? [] : new[] { store, "1000" }]));
        if (trust is not null) start.Environment["PROBE_TRUSTED_KEYS"] = trust;
        using Process process = Process.Start(start)!;
        Task<string> output = process.StandardOutput.ReadToEndAsync(), errors = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(60));
        if (process.ExitCode == 0 || await output != "") throw new Failed($"started with {control}: {await output}");
        return await errors;
    }

    /// <summary>Whether the programs of this scenario run on one carrier.</summary>
    internal static readonly AsyncLocal<bool> OneCarrier = new();
    internal int Id => _process.Id;
    internal async Task Kill() { _process.Kill(); await _process.WaitForExitAsync(); }

    /// <param name="under">A command that runs the program and keeps its process.</param>
    internal static async Task<App> StartAsync(string program, string? control = null, int drain = 0, string? store = null, int confirm = 0, string[]? under = null, string? trust = null, string? policy = null)
    {
        string path = Path.Combine(Path.GetTempPath(), "atto-" + Guid.NewGuid().ToString("N")[..12]);
        var listener = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        listener.Bind(new UnixDomainSocketEndPoint(path));
        listener.Listen(1);
        string[] deploy = control is null ? [] : [control, drain.ToString(), .. store is null ? [] : new[] { store, confirm.ToString() }];
        ProcessStartInfo start = Command([.. under ?? [], .. Self(["child", program, path, .. deploy])]);
        if (trust is not null) start.Environment["PROBE_TRUSTED_KEYS"] = trust;
        if (policy is not null) start.Environment["PROBE_DRAIN_POLICY"] = policy;
        if (OneCarrier.Value) start.Environment["ATTO_ROOT_CARRIERS"] = "1";
        var app = new App(Process.Start(start)!, listener, path);
        app._process.OutputDataReceived += (_, line) => app.Add(app._lines, line.Data);
        app._process.ErrorDataReceived += (_, line) => app.Add(app._errors, line.Data);
        app._process.BeginOutputReadLine();
        app._process.BeginErrorReadLine();
        var client = await listener.AcceptAsync().WaitAsync(TimeSpan.FromSeconds(60));
        var stream = new NetworkStream(client, ownsSocket: true);
        app._control = new StreamWriter(stream) { AutoFlush = true };
        _ = app.ReadAnswersAsync(new StreamReader(stream));
        await app.Line("ready");
        return app;
    }

    private async Task ReadAnswersAsync(StreamReader reader)
    {
        try
        {
            while (await reader.ReadLineAsync() is { } line)
            {
                int space = line.IndexOf(' ');
                TaskCompletionSource<string> answer;
                lock (_lines) answer = _answers[int.Parse(line[..space])];
                answer.TrySetResult(line[(space + 1)..]);
            }
        }
        catch (IOException) { }
    }

    private void Add(List<string> list, string? line)
    {
        if (line is null) return;
        TaskCompletionSource changed;
        lock (_lines) { list.Add(line); changed = _changed; _changed = New(); }
        changed.TrySetResult();
    }

    internal string[] Lines { get { lock (_lines) return [.. _lines]; } }
    internal string[] Errors { get { lock (_lines) return [.. _errors]; } }

    internal async Task Until(string what, Func<bool> done)
    {
        var clock = Stopwatch.StartNew();
        for (;;)
        {
            Task changed;
            lock (_lines) { if (done()) return; changed = _changed.Task; }
            if (_process.HasExited && !done()) throw new Failed($"{what}: the program ended\n{Text()}");
            if (clock.Elapsed > TimeSpan.FromSeconds(60)) throw new Failed($"{what}: timed out\n{Text()}");
            await Task.WhenAny(changed, Task.Delay(100));
        }
    }
    private string Text() => string.Join('\n', Lines) + "\n--- stderr\n" + string.Join('\n', Errors);

    internal Task Line(string text, int times = 1) => Until($"no line '{text}'", () => _lines.Count(line => line == text) >= times);
    internal void Send(params string[] lines) { foreach (string line in lines) _process.StandardInput.Write(line + "\n"); _process.StandardInput.Flush(); }

    internal async Task<string> Ask(string request)
    {
        var answer = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        int number;
        lock (_lines) { number = ++_next; _answers.Add(number, answer); _control.Write($"{number} {request}\n"); }
        return await answer.Task.WaitAsync(TimeSpan.FromSeconds(60));
    }

    internal async Task<(long Id, long Generation, bool Upgrading)> Actor(string name) => (await Actors(name)).Single();
    internal async Task<(long Id, long Generation, bool Upgrading)[]> Actors(string name) =>
        [.. (await Ask("actors")).Split(';').Select(text => text.Split(' ')).Where(known => known[1] == name)
            .Select(actor => (long.Parse(actor[0]), long.Parse(actor[2]), bool.Parse(actor[3])))];

    internal Task Queued(string name, int count) => Queue(name, queued => queued >= count, "never had " + count);
    // Programs here ignore it when their own mailbox is full, so a test must not overrun it.
    internal Task Room(string name) => Queue(name, queued => queued < 256, "stays full of");
    private async Task Queue(string name, Func<int, bool> done, string what)
    {
        var clock = Stopwatch.StartNew();
        for (;; await Task.Delay(2))
        {
            string[] actor = (await Ask("actors")).Split(';').Select(text => text.Split(' ')).Single(known => known[1] == name);
            if (done(int.Parse(actor[4]))) return;
            if (clock.Elapsed > TimeSpan.FromSeconds(60)) throw new Failed($"{name} {what} messages\n{Text()}");
        }
    }

    internal async Task<string> Load(string path)
    {
        string sha256 = Convert.ToHexString(SHA256.HashData(await File.ReadAllBytesAsync(path)));
        string answer = await Ask($"load {sha256} {path}");
        return int.TryParse(answer, out _) ? answer : throw new Failed("load: " + answer);
    }

    internal Task<string> Publish(long actor, string image, long generation, int drain = 30000, bool cancel = false) =>
        Ask($"publish {actor} {image} {generation} {drain} {(cancel ? "cancel" : "keep")}");

    internal async Task Finish()
    {
        Send("end");
        Scenarios.Same(await Ended(), 0, "exit code\n" + Text());
    }

    internal async Task<int> Ended()
    {
        await _process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(60));
        return _process.ExitCode;
    }

    public async ValueTask DisposeAsync()
    {
        if (!_process.HasExited) _process.Kill();
        await _process.WaitForExitAsync();
        _process.Dispose();
        _listener.Dispose();
        File.Delete(_path);
    }
}

internal static class Scenarios
{
    internal static void Same<T>(T actual, T expected, string what)
    {
        if (!EqualityComparer<T>.Default.Equals(actual, expected)) throw new Failed($"{what}: expected {expected}, got {actual}");
    }
    private static void Contains(string text, string part) { if (!text.Contains(part, StringComparison.Ordinal)) throw new Failed($"'{part}' is missing in '{text}'"); }

    private static readonly (string Name, string Program, Func<App, Func<string, string>, Task> Run)[] All =
    [
        ("state moves by a block and back", "store1", async (app, image) =>
        {
            app.Send("abc", "add"); await app.Line("v1 abc 1 shut added1");
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            Same(await app.Publish(store, next, 0), "Committed 1", "upgrade");
            app.Send("show"); await app.Line("v2 abc+ 10 shut loud1 added1 new 40");
            app.Send("add"); await app.Line("v2 abc+ 11 shut loud1 added1 new 41");
            Same(await app.Publish(store, "1", 1), "Committed 2", "downgrade");
            app.Send("show"); await app.Line("v1 abc+ 1 shut added1");
            await app.Ask("unload " + next);
            Same(await app.Ask("collected " + next), "yes", "nothing of the new version is left");
            app.Send("add"); await app.Line("v1 abc+ 2 open added1");
            await app.Finish();
            if (app.Lines.Contains("on_start v2") || app.Lines.Contains("tear_down v2")) throw new Failed("a hook of version 2 ran");
        }),
        ("a failed block keeps code and state", "store1", async (app, image) =>
        {
            app.Send("add13"); await app.Line("v1 none 13 shut added13");
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            Contains(await app.Publish(store, next, 0), "MigrationFailed 0 ");
            app.Send("show"); await app.Line("v1 none 13 shut added13", 2);
            app.Send("add"); await app.Line("v1 none 14 open added1");
            Same(await app.Publish(store, next, 0), "Committed 1", "second upgrade");
            app.Send("show"); await app.Line("v2 none+ 140 open loud1 added1 new 40");
            // The way back fails for a total of 77. Nobody gets there from 140, so it works.
            Same(await app.Publish(store, "1", 1), "Committed 2", "downgrade");
            app.Send("add"); await app.Line("v1 none+ 15 shut added1");
            await app.Finish();
            if (!app.Errors.Any(line => line.StartsWith("actor Store kept its code after a failed upgrade: ", StringComparison.Ordinal)))
                throw new Failed("no report: " + string.Join('|', app.Errors));
        }),
        ("a failed way back keeps the new version", "store1", async (app, image) =>
        {
            for (int i = 0; i < 7; i++) app.Send("add");
            await app.Line("v1 none 7 shut added1");
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            Same(await app.Publish(store, next, 0), "Committed 1", "upgrade");
            for (int i = 0; i < 7; i++) app.Send("add");
            await app.Line("v2 none+ 77 shut loud1 added1 new 47");
            Contains(await app.Publish(store, "1", 1), "MigrationFailed 1 ");
            app.Send("add"); await app.Line("v2 none+ 78 shut loud1 added1 new 48");
            Same(await app.Publish(store, "1", 1), "Committed 2", "second downgrade");
            await app.Finish();
        }),
        ("an upgrade waits for suspended receives", "store1", async (app, image) =>
        {
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            app.Send("slow"); await app.Line("v1 waits");
            Task<string> upgrade = app.Publish(store, next, 0);
            while (!(await app.Actor("Store")).Upgrading) { }
            app.Send("add");
            Same(await app.Publish(store, next, 0), "StaleGeneration 0", "a second upgrade");
            Same(await upgrade, "Committed 1", "upgrade");
            await app.Line("v2 none+ 1001 open loud1 added1 new 41".Replace("loud1 added1", "calm low"));
            string[] order = [.. app.Lines.Where(line => line[0] == 'v')];
            Same(string.Join('|', order), "v1 waits|v1 wakes|v1 none 100 open low|v2 none+ 1001 open calm low new 41", "order");
            await app.Finish();
        }),
        ("a drain that takes too long is given up", "store1", async (app, image) =>
        {
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            app.Send("long"); await app.Line("v1 waits");
            Task<string> upgrade = app.Publish(store, next, 0, drain: 300);
            while (!(await app.Actor("Store")).Upgrading) { }
            app.Send("add");
            Same(await upgrade, "DrainTimeout 0", "upgrade");
            await app.Line("v1 none 1 shut added1");
            if (app.Lines.Contains("v1 wakes")) throw new Failed("the message waited for the receive");
            await app.Line("v1 wakes");
            Same(await app.Publish(store, next, 0), "Committed 1", "second upgrade");
            app.Send("show"); await app.Line("v2 none+ 1010 shut loud1 added1 new 40");
            await app.Finish();
        }),
        ("a restart keeps migrated state and the new code", "store1", async (app, image) =>
        {
            app.Send("add"); await app.Line("v1 none 1 shut added1");
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            Same(await app.Publish(store, next, 0), "Committed 1", "upgrade");
            app.Send("fail"); await app.Line("on_start v2");
            app.Send("add"); await app.Line("v2 none+ 11 shut loud1 added1 new 41");
            Same(await app.Publish(store, "1", 1), "Committed 2", "downgrade");
            app.Send("fail"); await app.Line("on_start v1", 2);
            app.Send("show"); await app.Line("v1 none+ 1 shut added1");
            await app.Finish();
        }),
        // Each message is counted once, by whichever version has the actor.
        ("upgrades under load", "store1", async (app, image) =>
        {
            for (int i = 0; i < 8; i++) app.Send("add13");
            await app.Line("v1 none 104 open added13");
            string next = await app.Load(image("store2"));
            long store = (await app.Actor("Store")).Id;
            int sent = 0;
            for (int round = 0; round < 40; round++)
            {
                for (int i = 0; i < 10; i++, sent++) app.Send("add");
                Same(await app.Publish(store, round % 2 == 0 ? next : "1", round), $"Committed {round + 1}", "round " + round);
            }
            string[] Seen() => [.. app.Lines.Where(line => line.StartsWith("v1 none", StringComparison.Ordinal) || line.StartsWith("v2 none", StringComparison.Ordinal)).Skip(8)];
            await app.Until("messages were lost", () => Seen().Length >= sent);
            (string Version, long Total) Other((string Version, long Total) state) =>
                state.Version == "v1" ? ("v2", state.Total * 10) : ("v1", state.Total / 10);
            (string Version, long Total) state = ("v1", 104);
            foreach (string line in Seen())
            {
                string[] words = line.Split(' ');
                var now = (words[0], long.Parse(words[2]));
                bool found = false;
                for (int switches = 0; switches < 40 && !found; switches++, state = found ? state : Other(state))
                    if ((state.Version, state.Total + 1) == now) { state = now; found = true; break; }
                if (!found) throw new Failed("a message was lost or counted twice: " + line);
            }
            await app.Finish();
            Same(Seen().Length, sent, "messages");
        }),
        // Values cross between two programs in both directions.
        ("two versions exchange messages", "relay1", async (app, image) =>
        {
            app.Send("a"); await app.Line("back v1 1 a 1 green"); await app.Line("front v1 a");
            string next = await app.Load(image("relay2"));
            long front = (await app.Actor("Front")).Id, back = (await app.Actor("Back")).Id;
            Same(await app.Publish(front, next, 0), "Committed 1", "front");
            app.Send("b"); await app.Line("back v1 2 b 2 green"); await app.Line("front v2 b");
            Same(await app.Publish(back, next, 0), "Committed 1", "back");
            app.Send("c"); await app.Line("back v2 3 c 3 green"); await app.Line("front v2 c");
            Same(await app.Publish(front, "1", 1), "Committed 2", "front again");
            app.Send("count", "d"); await app.Line("back v2 4 d 104 green"); await app.Line("front v1 d");
            app.Send("fail", "e"); await app.Line("back v2 5 e 105 green"); await app.Line("front v1 e");
            await app.Finish();
        }),
        ("fields without a block", "counter", async (app, image) =>
        {
            app.Send("x"); await app.Line("one v1 6");
            string next = await app.Load(image("counter-more"));
            long counter = (await app.Actor("Counter")).Id;
            Same(await app.Publish(counter, next, 0), "Committed 1", "upgrade");
            // `label` keeps its stored value, and the new field starts from its literal.
            app.Send("x"); await app.Line("one v1 7 41");
            Contains(await app.Publish(counter, "1", 1), "Refused 1 E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'extra' was removed or renamed");
            app.Send("x"); await app.Line("one v1 8 42");
            await app.Finish();
        }),
        // The new program has array classes of its own, so the elements are copied.
        ("arrays in the state", "lists", async (app, image) =>
        {
            app.Send("x", "x"); await app.Line("one 1 -10"); await app.Line("one 1 2 -11 +20");
            long lists = (await app.Actor("Lists")).Id;
            Same(await app.Publish(lists, await app.Load(image("lists-next")), 0), "Committed 1", "upgrade");
            app.Send("x"); await app.Line("two 1 2 3 -12 +20 -30");
            app.Send("fail", "x"); await app.Line("two 1 2 3 4 -13 +20 -30 +40");
            Contains(await app.Publish(lists, await app.Load(image("lists-row")), 1), "Refused 1 E_UPGRADE_MIGRATE_MISSING: actor Lists: field 'rows' changed its type");
            Contains(await app.Publish(lists, await app.Load(image("lists-words")), 1), "Refused 1 E_UPGRADE_MIGRATE_MISSING: actor Lists: field 'words' changed its type");
            Contains(await app.Publish(lists, await app.Load(image("lists-more")), 1), "Refused 1 E_UPGRADE_FIELD_UNSOURCED: actor Lists: new field 'extra'");
            Same(await app.Publish(lists, "1", 1), "Committed 2", "back");
            app.Send("x"); await app.Line("one 1 2 3 4 5 -14 +20 -30 +40 -50");
            await app.Finish();
        }),
        // The sender still makes pairs, so code for triples must never get one.
        ("the length of a tuple in a message counts", "pair2", async (app, image) =>
        {
            app.Send("x"); await app.Line("one v1 6");
            long counter = (await app.Actor("Counter")).Id;
            Same(await app.Publish(counter, await app.Load(image("pair3")), 0), "Committed 1", "triples");
            app.Send("x", "x"); await Task.Delay(100);
            Same(await app.Publish(counter, await app.Load(image("pair2-next")), 1), "Committed 2", "pairs");
            app.Send("x"); await app.Line("two v1 8");
            Same(string.Join('|', app.Lines), "ready|one v1 6|two v1 8", "lines");
            await app.Finish();
        }),
        ("a changed enum is converted by a block", "level1", async (app, image) =>
        {
            app.Send("x"); await app.Line("one high6 6");
            long counter = (await app.Actor("Counter")).Id;
            Contains(await app.Publish(counter, await app.Load(image("level-inplace")), 0), "Refused 0 E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'level' changed its type");
            Same(await app.Publish(counter, await app.Load(image("level2")), 0), "Committed 1", "upgrade");
            app.Send("x"); await app.Line("two peak6/0 7");
            await app.Finish();
        }),
        ("a double in the state is carried and converted", "double1", async (app, image) =>
        {
            app.Send("x", "x"); await app.Line("one 0.35 6"); await app.Line("one 0.6 7");
            long counter = (await app.Actor("Counter")).Id;
            Same(await app.Publish(counter, await app.Load(image("double2")), 0), "Committed 1", "upgrade");
            app.Send("x"); await app.Line("two 0.06 8");
            await app.Finish();
        }),
        // The enum stores the number of the actor, which no program changes.
        ("an enum in the state holds an ActorRef", "mesh1", async (app, image) =>
        {
            app.Send("x"); await app.Line("hub1 nobody x");
            app.Send("left", "a"); await app.Line("log1 left hub1 L a");
            string next = await app.Load(image("mesh2")), route = await app.Load(image("mesh-route"));
            long hub = (await app.Actor("Hub")).Id;
            // A queued message brings another reference to the new code.
            app.Send("wait", "right", "b"); await app.Line("hub1 waits"); await app.Queued("Hub", 2);
            Same(await app.Publish(hub, next, 0), "Committed 1", "hub");
            await app.Line("log1 right hub2 R b");
            foreach (var (log, _, _) in await app.Actors("Log")) Same(await app.Publish(log, next, 0), "Committed 1", "log");
            app.Send("c"); await app.Line("log2 right hub2 R c");
            // Blocks move the reference to another enum and back.
            Same(await app.Publish(hub, route, 1), "Committed 2", "route");
            app.Send("d"); await app.Line("log2 right hub3 R d");
            app.Send("left", "fail", "e"); await app.Line("log2 left hub3 L! e");
            Same(await app.Publish(hub, next, 2), "Committed 3", "route back");
            app.Send("f"); await app.Line("log2 left hub2 L f");
            Contains(await app.Publish(hub, await app.Load(image("mesh-journal")), 3), "Refused 3 E_UPGRADE_MIGRATE_MISSING: actor Hub: field 'link' changed its type");
            app.Send("g"); await app.Line("log2 left hub2 L g");
            await app.Finish();
        }),
        // What both versions know runs on the new code, as the same variant with
        // the same payload. The old code goes on until the last message only it knows.
        ("queued variants keep their meaning", "desk", async (app, image) =>
        {
            string next = await app.Load(image("desk-variants"));
            long desk = (await app.Actor("Desk")).Id;
            app.Send("wait", "add", "gone", "quiet", "bye", "add", "quiet", "sale");
            await app.Line("desk1 waits"); await app.Queued("Desk", 7);
            Task<string> upgrade = app.Publish(desk, next, 0);
            while (!(await app.Actor("Desk")).Upgrading) { }
            app.Send("late"); await app.Line("main CLOSED: actor Desk does not take this version of the message");
            Same((await app.Actor("Desk")).Generation, 0, "generation while old mail waits");
            Same(await upgrade, "Committed 1", "upgrade");
            await app.Line("till1 sale 5/2");
            app.Send("add", "wait"); await app.Line("desk2 wakes");
            Same(Of(app, "desk"), "desk1 waits|desk1 wakes|desk1 add 7!|desk1 old gone|desk1 quiet|desk1 old bye|" +
                "desk2 add 7!|desk2 quiet|desk2 add 7!|desk2 waits|desk2 wakes", "order");
            await app.Finish();
        }),
        ("a changed variant ends on the old code", "desk", async (app, image) =>
        {
            long desk = (await app.Actor("Desk")).Id, generation = 0;
            foreach (var (name, last) in new[] { ("desk-payload", "desk2 quiet"), ("desk-name", "desk1 quiet") })
            {
                string next = await app.Load(image(name));
                int from = app.Lines.Length;
                app.Send("wait", "quiet", "add", "quiet"); await app.Queued("Desk", 3);
                Same(await app.Publish(desk, next, generation), $"Committed {++generation}", name);
                string expected = "desk1 waits|desk1 wakes|desk1 quiet|desk1 add 7!|" + last;
                await app.Until("messages are missing", () => app.Lines.Length >= from + 5);
                Same(string.Join('|', app.Lines.Skip(from)), expected, name);
                Same(await app.Publish(desk, "1", generation), $"Committed {++generation}", name + " back");
                await app.Ask("unload " + next);
                Same(await app.Ask("collected " + next), "yes", "nothing of the new version is left");
            }
            await app.Finish();
        }),
        // No type name that the till mentions changes, except in the last version.
        ("a changed nested type ends on the old code", "desk", async (app, image) =>
        {
            long desk = (await app.Actor("Desk")).Id, till = (await app.Actor("Till")).Id, deskAt = 0, tillAt = 0;
            foreach (var (name, told) in new[] { ("till-field", "5/2"), ("till-type", "5/yes"), ("till-order", "2/5"), ("till-class", "5/2") })
            {
                string next = await app.Load(image(name));
                int from = app.Lines.Length;
                string expected = "till1 waits";
                async Task Seen(string more)
                {
                    expected += more;
                    await app.Until("lines are missing", () => app.Lines.Length >= from + expected.Split('|').Length);
                    Same(string.Join('|', app.Lines.Skip(from)), expected, name);
                }
                app.Send("slow sale", "sale", "sale"); await app.Queued("Till", 2);
                Same(await app.Publish(desk, next, deskAt), $"Committed {++deskAt}", name + " desk");
                Task<string> upgrade = app.Publish(till, next, tillAt);
                while (!(await app.Actor("Till")).Upgrading) { }
                // The new desk writes what the till reads only after its switch.
                app.Send("sale");
                await Seen("|desk2 FULL: actor Till does not take this message yet|till1 slow 5/2|till1 sale 5/2|till1 sale 5/2");
                Same(await upgrade, $"Committed {++tillAt}", name + " till");
                app.Send("sale"); await Seen("|till2 sale " + told);
                Same(await app.Publish(desk, "1", deskAt), $"Committed {++deskAt}", name + " desk back");
                app.Send("sale"); await Seen("|desk1 CLOSED: actor Till does not take this version of the message");
                Same(await app.Publish(till, "1", tillAt), $"Committed {++tillAt}", name + " till back");
            }
            await app.Finish();
        }),
        ("old mail that takes too long keeps the old code", "desk", async (app, image) =>
        {
            string next = await app.Load(image("desk-variants"));
            long desk = (await app.Actor("Desk")).Id;
            app.Send("long", "gone", "add"); await app.Queued("Desk", 2);
            Same(await app.Publish(desk, next, 0, drain: 200), "DrainTimeout 0", "upgrade");
            if (app.Lines.Contains("desk1 wakes")) throw new Failed("the receive ended too early to test this");
            app.Send("later"); await app.Line("desk1 old later");
            Same(Of(app, "desk"), "desk1 waits|desk1 wakes|desk1 old gone|desk1 add 7!|desk1 old later", "order");
            Same(await app.Publish(desk, next, 0), "Committed 1", "second upgrade");
            app.Send("add"); await app.Line("desk2 add 7!");
            await app.Finish();
        }),
        // An int is only in the physical mailbox, so the actor counts it.
        ("queued numbers are old mail for code that takes text", "numbers", async (app, image) =>
        {
            string next = await app.Load(image("numbers-text"));
            long counter = (await app.Actor("Counter")).Id;
            app.Send("x", "x", "x");
            // By then main has sent all three. Two queued ones could be the first two.
            await app.Line("one v1 6"); await app.Queued("Counter", 1);
            Same(await app.Publish(counter, next, 0), "Committed 1", "upgrade");
            await app.Line("one v1 8");
            Same(string.Join('|', app.Lines), "ready|one v1 6|one v1 7|one v1 8", "lines");
            app.Send("x"); await Task.Delay(100);
            Same(await app.Publish(counter, "1", 1), "Committed 2", "back");
            app.Send("x"); await app.Line("one v1 9");
            await app.Finish();
        }),
        // Every message runs once and in order, or its sender is told.
        ("other messages under load", "desk", async (app, image) =>
        {
            string next = await app.Load(image("desk-variants"));
            long desk = (await app.Actor("Desk")).Id;
            var names = new List<string>();
            for (int round = 0; round < 30; round++)
            {
                for (int i = 0; i < 10; i++)
                {
                    if (i % 3 == 0) names.Add($"m{round}.{i}");
                    app.Send(i % 3 == 0 ? names[^1] : "add");
                }
                Same(await app.Publish(desk, round % 2 == 0 ? next : "1", round), $"Committed {round + 1}", "round " + round);
            }
            int Adds() => app.Lines.Count(line => line is "desk1 add 7!" or "desk2 add 7!");
            int Told() => app.Lines.Count(line => line.StartsWith("main ", StringComparison.Ordinal));
            string[] Old() => [.. app.Lines.Where(line => line.StartsWith("desk1 old ", StringComparison.Ordinal)).Select(line => line[10..])];
            await app.Until("messages were lost", () => Adds() >= 180 && Old().Length + Told() >= names.Count);
            await app.Finish();
            Same(Adds(), 180, "adds");
            Same(Old().Length + Told(), names.Count, "other messages");
            Same(string.Join('|', Old()), string.Join('|', names.Where(Old().Contains)), "order");
            if (Old().Length < 10) throw new Failed($"only {Old().Length} old messages");
        }),
        // The till has accepted the message but does not have it yet, so it waits.
        ("a send of a running turn counts as old mail", "desk", async (app, image) =>
        {
            string next = await app.Load(image("till-field"));
            long till = (await app.Actor("Till")).Id;
            // Not "desk1 is busy": with few processors that line waits for the end of the turn.
            app.Send("busy sale"); await app.Queued("Till", 1);
            Task<string> upgrade = app.Publish(till, next, 0);
            while (!(await app.Actor("Till")).Upgrading) { }
            if (app.Lines.Any(line => line.StartsWith("desk1 is done", StringComparison.Ordinal))) throw new Failed("the turn ended too early to test this");
            Same(await upgrade, "Committed 1", "upgrade");
            await app.Line("till1 busy 5/2");
            await app.Finish();
        }),
        // The desk sends to the till while the till changes what it reads.
        ("sends of a running turn under load", "desk", async (app, image) =>
        {
            string next = await app.Load(image("till-field"));
            long till = (await app.Actor("Till")).Id;
            int sent = 0;
            for (int round = 0; round < 60; round++)
            {
                await app.Room("Desk");
                for (int i = 0; i < 20; i++, sent++) app.Send("sale");
                Same(await app.Publish(till, round % 2 == 0 ? next : "1", round), $"Committed {round + 1}", "round " + round);
            }
            int Sold() => app.Lines.Count(line => line == "till1 sale 5/2");
            int Told() => app.Lines.Count(line => line.StartsWith("desk1 CLOSED: ", StringComparison.Ordinal) || line.StartsWith("desk1 FULL: ", StringComparison.Ordinal));
            await app.Until("messages were lost", () => Sold() + Told() >= sent);
            await app.Finish();
            Same(Sold() + Told(), sent, "messages");
            if (Sold() < 20 || Told() < 20) throw new Failed($"{Sold()} sold, {Told()} refused");
        }),
        ("everything else is refused", "counter", async (app, image) =>
        {
            long counter = (await app.Actor("Counter")).Id;
            foreach (var (name, reason) in new[]
            {
                ("counter-init", "E_UPGRADE_SEAM_INCOMPATIBLE: actor Counter: the init parameters changed"),
                ("counter-serial", "E_UPGRADE_SEAM_INCOMPATIBLE: actor Counter: the actor kind changed"),
                ("counter-retyped", "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'label' changed its type, which needs an 'upgrade from' block"),
                ("counter-renamed", "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'label' was removed or renamed, which needs an 'upgrade from' block"),
                ("counter-wrong-block", "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'label' was removed or renamed, and no 'upgrade from' block names exactly the previous fields"),
                ("counter-started", "E_UPGRADE_FIELD_UNSOURCED: actor Counter: new field 'extra' has no literal to start from"),
            })
            {
                string answer = await app.Publish(counter, await app.Load(image(name)), 0);
                Contains(answer, "Refused 0 " + reason);
                // The compiler gave the same reasons before the program ran.
                string[] told = await File.ReadAllLinesAsync(Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(image(name)))!, name + ".refused"));
                Same(answer, "Refused 0 " + string.Join("; ", told), name + " at build time");
            }
            Same(await app.Publish(counter, await app.Load(image("counter-more")), 3), "StaleGeneration 0", "stale");
            string file = image("counter-more"), other = new('0', 64);
            Contains(await app.Ask($"load {other} {file}"), "E_UPGRADE_IMAGE: the file has another SHA-256");
            string text = Path.GetTempFileName();
            try
            {
                await File.WriteAllTextAsync(text, "not a program");
                Contains(await app.Ask($"load {Convert.ToHexString(SHA256.HashData("not a program"u8))} {text}"), "E_UPGRADE_IMAGE: the file is not a compiled program");
            }
            finally { File.Delete(text); }
            string runtime = typeof(SourceActorVersion).Assembly.Location;
            Contains(await app.Ask($"load {Convert.ToHexString(SHA256.HashData(await File.ReadAllBytesAsync(runtime)))} {runtime}"), "E_UPGRADE_IMAGE: the file has no general actors");
            app.Send("x"); await app.Line("one v1 6");
            await app.Finish();
        }),
    ];

    private static string Of(App app, string actor) => string.Join('|', app.Lines.Where(line => line.StartsWith(actor, StringComparison.Ordinal)));

    internal static async Task<int> RunAsync(string images, string name)
    {
        string Image(string name) => Path.Combine(images, name + ".net", "Program.dll");
        (string Name, Func<Task> Run)[] chosen = [.. All.Concat(DrainScenarios.Each).Select(scenario => (scenario.Name, (Func<Task>)(async () =>
        {
            await using App app = await App.StartAsync(Image(scenario.Program));
            await scenario.Run(app, Image);
        }))).Concat(RuleScenarios.Each.Select(scenario => (scenario.Name, (Func<Task>)(async () =>
        {
            await using App app = await App.StartAsync(Image(scenario.Program));
            await scenario.Run(app, Image, images);
        })))).Concat(DeployScenarios.Each.Concat(WebScenarios.Each).Select(scenario => (scenario.Name, (Func<Task>)(async () =>
        {
            // With several carriers a worker stays with the one that used it last. Then four
            // requests can reach one worker, and a scenario cannot expect an answer from each.
            App.OneCarrier.Value = WebScenarios.Each.Any(web => web.Name == scenario.Name) && scenario.Name != WebScenarios.Concurrent;
            await using Operator app = await Operator.StartAsync(scenario.Program, Image, scenario.Drain);
            await scenario.Run(app);
        })))).Concat(DrainScenarios.Deploys.Select(scenario => (scenario.Name, (Func<Task>)(async () =>
        {
            await using Operator app = await Operator.StartAsync(scenario.Program, Image, scenario.Drain, policy: scenario.Policy);
            await scenario.Run(app);
        })))).Where(scenario => scenario.Name.Contains(name, StringComparison.Ordinal))];
        int failed = chosen.Length == 0 ? 1 : 0;
        using var slots = new SemaphoreSlim(4);
        await Task.WhenAll(chosen.Select(async scenario =>
        {
            await slots.WaitAsync();
            try
            {
                await scenario.Run();
                Console.WriteLine("PASS " + scenario.Name);
            }
            catch (Exception failure)
            {
                Interlocked.Increment(ref failed);
                Console.WriteLine($"FAIL {scenario.Name}: {failure.Message}");
            }
            finally { slots.Release(); }
        }));
        Console.WriteLine(failed == 0 ? $"ATTO_NET_GENERAL_ACTOR_UPGRADE_PASS scenarios={chosen.Length}" : $"{failed} of {chosen.Length} scenarios failed");
        return failed == 0 ? 0 : 1;
    }
}

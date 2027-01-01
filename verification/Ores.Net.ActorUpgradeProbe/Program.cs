// Upgrades live general actors of a running program to other compiled versions.
//
//   Ores.Net.ActorUpgradeProbe IMAGES         runs every scenario
//   Ores.Net.ActorUpgradeProbe child PROGRAM SOCKET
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
using Ores.Net.Runtime.Http;

if (args is ["child", var guest, var socket]) return await Child.RunAsync(guest, socket);
if (args is not [var images]) { Console.Error.WriteLine("usage: Ores.Net.ActorUpgradeProbe IMAGES"); return 2; }
return await Scenarios.RunAsync(Path.GetFullPath(images));

internal static class Child
{
    private static readonly ConcurrentDictionary<int, WeakReference> Contexts = new();
    private static readonly ConcurrentDictionary<int, SourceActorImage> Images = new();
    private static int s_last = 1;

    internal static async Task<int> RunAsync(string path, string socket)
    {
        Assembly program = Assembly.LoadFrom(path);
        var own = (IReadOnlyList<SourceActorVersion>)program.GetType("Oreslang.Generated.ProgramActors")!.GetProperty("Versions")!.GetValue(null)!;
        var run = (Func<Task<long>>)program.GetType("Oreslang.Generated.NominalProgram")!.GetMethod("RunAsync")!.CreateDelegate(typeof(Func<Task<long>>));
        var actorOperator = new SourceActorOperator();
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
                return string.Join(';', actorOperator.Actors().Select(actor => $"{actor.Id} {actor.Name} {actor.Generation} {actor.Upgrading}"));
            case ["load", var sha256, var path]:
                return await LoadAsync(path, sha256);
            case ["publish", var id, var image, var generation, var drain]:
            {
                string name = actorOperator.Actors().First(actor => actor.Id == long.Parse(id)).Name;
                SourceActorVersion version = image == "1" ? own.First(known => known.Name == name) : Images[int.Parse(image)][name];
                var result = await actorOperator.UpgradeAsync(long.Parse(id), version, long.Parse(generation), TimeSpan.FromMilliseconds(int.Parse(drain)));
                return $"{result.Outcome} {result.Generation} {string.Join("; ", result.Reasons)}".TrimEnd();
            }
            case ["unload", var image]:
                Forget(int.Parse(image));
                return "ok";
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

    internal static async Task<App> StartAsync(string program)
    {
        string path = Path.Combine(Path.GetTempPath(), "atto-" + Guid.NewGuid().ToString("N")[..12]);
        var listener = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        listener.Bind(new UnixDomainSocketEndPoint(path));
        listener.Listen(1);
        var start = new ProcessStartInfo(Environment.ProcessPath!) { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true };
        // `dotnet probe.dll` and the program's own launcher both work.
        if (Path.GetFileNameWithoutExtension(Environment.ProcessPath!) == "dotnet") start.ArgumentList.Add(typeof(App).Assembly.Location);
        foreach (string argument in new[] { "child", program, path }) start.ArgumentList.Add(argument);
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

    internal async Task<(long Id, long Generation, bool Upgrading)> Actor(string name)
    {
        string[] actor = (await Ask("actors")).Split(';').Select(text => text.Split(' ')).Single(known => known[1] == name);
        return (long.Parse(actor[0]), long.Parse(actor[2]), bool.Parse(actor[3]));
    }

    internal async Task<string> Load(string path)
    {
        string sha256 = Convert.ToHexString(SHA256.HashData(await File.ReadAllBytesAsync(path)));
        string answer = await Ask($"load {sha256} {path}");
        return int.TryParse(answer, out _) ? answer : throw new Failed("load: " + answer);
    }

    internal Task<string> Publish(long actor, string image, long generation, int drain = 30000) => Ask($"publish {actor} {image} {generation} {drain}");

    internal async Task Finish()
    {
        Send("end");
        await _process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(60));
        Scenarios.Same(_process.ExitCode, 0, "exit code\n" + Text());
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
        ("a changed enum is converted by a block", "level1", async (app, image) =>
        {
            app.Send("x"); await app.Line("one high6 6");
            long counter = (await app.Actor("Counter")).Id;
            Contains(await app.Publish(counter, await app.Load(image("level-inplace")), 0), "Refused 0 E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'level' changed its type");
            Same(await app.Publish(counter, await app.Load(image("level2")), 0), "Committed 1", "upgrade");
            app.Send("x"); await app.Line("two peak6/0 7");
            await app.Finish();
        }),
        ("everything else is refused", "counter", async (app, image) =>
        {
            long counter = (await app.Actor("Counter")).Id;
            foreach (var (name, reason) in new[]
            {
                ("counter-message", "E_UPGRADE_SEAM_INCOMPATIBLE: actor Counter: message protocol changed"),
                ("counter-init", "E_UPGRADE_SEAM_INCOMPATIBLE: actor Counter: the init parameters changed"),
                ("counter-serial", "E_UPGRADE_SEAM_INCOMPATIBLE: actor Counter: the actor kind changed"),
                ("counter-retyped", "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'label' changed its type, which needs an 'upgrade from' block"),
                ("counter-renamed", "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'label' was removed or renamed, which needs an 'upgrade from' block"),
                ("counter-wrong-block", "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'label' was removed or renamed, and no 'upgrade from' block names exactly the previous fields"),
                ("counter-started", "E_UPGRADE_FIELD_UNSOURCED: actor Counter: new field 'extra' has no literal to start from"),
            })
                Contains(await app.Publish(counter, await app.Load(image(name)), 0), "Refused 0 " + reason);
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

    internal static async Task<int> RunAsync(string images)
    {
        string Image(string name) => Path.Combine(images, name + ".net", "Program.dll");
        int failed = 0;
        using var slots = new SemaphoreSlim(4);
        await Task.WhenAll(All.Select(async scenario =>
        {
            await slots.WaitAsync();
            try
            {
                await using App app = await App.StartAsync(Image(scenario.Program));
                await scenario.Run(app, Image);
                Console.WriteLine("PASS " + scenario.Name);
            }
            catch (Exception failure)
            {
                Interlocked.Increment(ref failed);
                Console.WriteLine($"FAIL {scenario.Name}: {failure.Message}");
            }
            finally { slots.Release(); }
        }));
        Console.WriteLine(failed == 0 ? $"ATTO_NET_GENERAL_ACTOR_UPGRADE_PASS scenarios={All.Length}" : $"{failed} of {All.Length} scenarios failed");
        return failed == 0 ? 0 : 1;
    }
}

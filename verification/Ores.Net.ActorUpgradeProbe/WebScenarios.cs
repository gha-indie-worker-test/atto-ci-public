// What `atto-deploy` does to HTTP actors while they serve requests.
using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;

/// <summary>One kept connection. It never repeats a request, so that a lost answer is seen.</summary>
internal sealed class WebClient(int port) : IDisposable
{
    private TcpClient? _client;
    private StreamReader? _reader;

    internal async Task<(int Status, string Body)> Get(string path)
    {
        if (_client is null)
        {
            _client = new TcpClient { NoDelay = true };
            await _client.ConnectAsync(IPAddress.Loopback, port);
            _reader = new StreamReader(_client.GetStream(), Encoding.ASCII);
        }
        await _client.GetStream().WriteAsync(Encoding.ASCII.GetBytes($"GET {path} HTTP/1.1\r\nHost: atto\r\n\r\n"));
        string first = await Line();
        int length = 0;
        bool close = false;
        for (string line; (line = await Line()).Length != 0;)
        {
            if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) length = int.Parse(line[15..]);
            close |= line.Replace(" ", "").Equals("Connection:close", StringComparison.OrdinalIgnoreCase);
        }
        var body = new char[length];
        if (await _reader!.ReadBlockAsync(body).AsTask().WaitAsync(TimeSpan.FromSeconds(30)) != length) throw new Failed(path + ": half an answer");
        if (close) Dispose();
        return (int.Parse(first.Split(' ')[1]), new string(body));
    }

    private async Task<string> Line() => await _reader!.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(30)) ?? throw new Failed("the server closed the connection without an answer");

    public void Dispose() { _client?.Dispose(); _client = null; }
}

internal static class WebScenarios
{
    private static void Same<T>(T actual, T expected, string what) => Scenarios.Same(actual, expected, what);
    private static int Port(Operator app) => int.Parse(app.App.Lines.First(line => line.StartsWith("port ", StringComparison.Ordinal))[5..]);

    /// <summary>The answers to some requests, one after the other.</summary>
    private static async Task<string[]> Ask(WebClient client, int times, string path = "/count")
    {
        var answers = new string[times];
        for (int at = 0; at < times; ++at)
        {
            var (status, body) = await client.Get(path);
            Same(status, 200, path + " " + body);
            answers[at] = body;
        }
        return answers;
    }
    private static string Sorted(IEnumerable<string> answers) => string.Join(',', answers.Order(StringComparer.Ordinal));
    private static string Show(Dictionary<string, string> cohort, params string[] keys) => string.Join(' ', keys.Select(key => cohort.GetValueOrDefault(key, "-")));

    private static Task Settled(Operator app, string cohort, string members) =>
        app.Until($"{cohort} is not {members}", async () => Show(await app.Inspect(cohort), "members", "on_candidate", "stable_unhealthy", "candidate_unhealthy") == members);

    private static async Task Finish(Operator app)
    {
        using var client = new WebClient(Port(app));
        Same((await client.Get("/stop")).Status, 200, "stop");
        await app.App.Finish();
    }

    /// <summary>Requests from several clients until the work is done. Returns every answer.</summary>
    private static async Task<(int Status, string Body)[]> During(Operator app, string path, int clients, Task work)
    {
        var answers = new ConcurrentBag<(int, string)>();
        await Task.WhenAll(Enumerable.Range(0, clients).Select(_ => Task.Run(async () =>
        {
            using var client = new WebClient(Port(app));
            do answers.Add(await client.Get(path)); while (!work.IsCompleted);
        })));
        await work;
        return [.. answers];
    }

    /// <summary>Workers that count their requests gave every number once each, without a gap.</summary>
    private static void Counted(IEnumerable<string> bodies, int workers, int before, int word)
    {
        int[] numbers = [.. bodies.Select(body => int.Parse(body.Split(' ')[word]))];
        int previous = workers;
        for (int number = before + 1, left = numbers.Length; left > 0; ++number)
        {
            int found = numbers.Count(known => known == number);
            if (found == 0 || found > previous) throw new Failed($"{found} workers counted {number}, and {previous} the number before");
            (previous, left) = (found, left - found);
        }
    }

    /// <summary>The scenario whose requests come from many clients, on several carriers.</summary>
    internal const string Concurrent = "a canary loses no request and no count";

    internal static readonly (string Name, string Program, int Drain, Func<Operator, Task> Run)[] Each =
    [
        ("web workers change their code and keep their state", "web", 30000, async app =>
        {
            using var client = new WebClient(Port(app));
            Same(Show(await app.Inspect("Counter"), "members", "arguments"), "0 -", "no worker yet");
            Same(Sorted(await Ask(client, 8)), "v1 1 started,v1 1 started,v1 1 started,v1 1 started,v1 2 started,v1 2 started,v1 2 started,v1 2 started", "before");
            await app.Stage(0, "web-v2", "Counter");
            await app.Traffic(0, "0.01", "Counter"); // at least one
            await Settled(app, "Counter", "4 1 0 0");
            Same(Sorted(await Ask(client, 4)), "v1 3 started,v1 3 started,v1 3 started,v2 3 started", "one worker");
            await app.Traffic(0, "50", "Counter");
            await Settled(app, "Counter", "4 2 0 0");
            Same(Sorted(await Ask(client, 4)), "v1 4 started,v1 4 started,v2 4 started,v2 4 started", "half");
            await app.Traffic(0, "0", "Counter");
            await Settled(app, "Counter", "4 0 0 0");
            Same(Sorted(await Ask(client, 4)), "v1 5 started,v1 5 started,v1 5 started,v1 5 started", "back");
            await app.Traffic(0, "100", "Counter");
            await Settled(app, "Counter", "4 4 0 0");
            await app.Deploy(0, "promote", "Counter");
            Same(Sorted(await Ask(client, 4)), "v2 6 started,v2 6 started,v2 6 started,v2 6 started", "promoted");
            Same(Show(await app.Inspect("Counter"), "stable", "candidate"), app.Digests("web-v2") + " none", "after");
            Same((await Ask(client, 1, "/solo"))[0], "v1 solo 1", "another actor of the program");
            await Finish(app);
        }),
        ("a pool that is not full yet has the same share", "web", 30000, async app =>
        {
            using var client = new WebClient(Port(app));
            await app.Stage(0, "web-v2", "Counter");
            await app.Traffic(0, "50", "Counter");
            string[] answers = await Ask(client, 4);
            Same(Sorted(answers), "v1 1 started,v1 1 started,v2 1 started,v2 1 started", "new workers");
            await Settled(app, "Counter", "4 2 0 0");
            await Finish(app);
        }),
        (Concurrent, "web", 30000, async app =>
        {
            await app.Stage(0, "web-v2", "Counter");
            await app.Stage(0, "web-v2", "Solo");
            Task canary = app.Deploy(0, "canary", "Counter", "--steps", "25,50,100", "--samples", "200", "--step-timeout", "60");
            Task solo = app.Deploy(0, "canary", "Solo", "--steps", "100", "--samples", "10", "--step-timeout", "60");
            Task<(int Status, string Body)[]> counts = During(app, "/count", 8, canary), solos = During(app, "/solo", 3, solo);
            foreach (var (answers, workers, word) in new[] { (await counts, 4, 1), (await solos, 1, 2) })
            {
                Same(answers.Count(answer => answer.Status != 200), 0, "requests that failed");
                Counted(answers.Select(answer => answer.Body), workers, 0, word);
                Same(answers.Any(answer => answer.Body.StartsWith("v2", StringComparison.Ordinal)), true, "the new version answered");
            }
            using var client = new WebClient(Port(app));
            Same((await Ask(client, 4)).Concat(await Ask(client, 1, "/solo")).All(answer => answer.StartsWith("v2 ", StringComparison.Ordinal)), true, "promoted");
            Same(Show(await app.Inspect("Counter"), "canary", "candidate"), "promoted none", "after");
            await Finish(app);
        }),
        ("bad answers of a canary take it back", "web", 30000, async app =>
        {
            await app.Stage(0, "web-broken", "Counter");
            Task canary = app.Deploy(1, "canary", "Counter", "--steps", "25,100", "--samples", "1000000", "--step-timeout", "60", "--failures", "3");
            var answers = await During(app, "/count", 4, canary);
            Same(Show(await app.Inspect("Counter"), "canary", "candidate", "on_candidate"), "rolled-back none 0", "after");
            int bad = answers.Count(answer => answer.Status == 503);
            Same(bad >= 4 && bad + answers.Count(answer => answer.Status == 200) == answers.Length, true, $"{bad} bad answers, and no others");
            using var client = new WebClient(Port(app));
            // The failed version counted too, and its worker kept that.
            string[] after = await Ask(client, 4);
            Same(after.All(answer => answer.StartsWith("v1 ", StringComparison.Ordinal)) && after.Sum(answer => int.Parse(answer.Split(' ')[1])) == answers.Length + 4, true,
                $"{answers.Length} requests, then {Sorted(after)}");
            await Finish(app);
        }),
        ("a crash of a canary takes it back", "web", 30000, async app =>
        {
            using var client = new WebClient(Port(app));
            await Ask(client, 8);
            await app.Stage(0, "web-panics", "Counter");
            Task canary = app.Deploy(1, "canary", "Counter", "--steps", "25,100", "--samples", "1000000", "--step-timeout", "60");
            var answers = await During(app, "/count", 1, canary);
            Same(Show(await app.Inspect("Counter"), "canary", "candidate"), "rolled-back none", "after");
            // A failure is enough, and no second worker tries the version.
            int bad = answers.Count(answer => answer.Status == 500);
            Same(bad >= 1 && bad + answers.Count(answer => answer.Status == 200) == answers.Length, true, $"{bad} crashes, and no other failures");
            Same((await Ask(client, 4)).All(answer => answer.StartsWith("v1 ", StringComparison.Ordinal)), true, "after");
            await Finish(app);
        }),
        ("actors of one request get a share of the requests", "web", 30000, async app =>
        {
            using var client = new WebClient(Port(app));
            await app.Stage(0, "web-v2", "Fresh");
            await app.Traffic(0, "25", "Fresh");
            Same((await Ask(client, 40, "/fresh")).Count(answer => answer == "v2 fresh"), 10, "a quarter of the requests");
            await app.Traffic(0, "0", "Fresh");
            Task canary = app.Deploy(0, "canary", "Fresh", "--steps", "10,100", "--samples", "20", "--step-timeout", "60");
            var answers = await During(app, "/fresh", 4, canary);
            Same(answers.Count(answer => answer.Status != 200), 0, "requests that failed");
            Same(Sorted((await Ask(client, 4, "/fresh")).Distinct()), "v2 fresh", "promoted");
            await Finish(app);
        }),
        ("web versions that do not fit are refused", "web", 30000, async app =>
        {
            using var client = new WebClient(Port(app));
            await Ask(client, 4);
            foreach (var (image, cohort, options) in new (string, string, string[])[]
            {
                ("web-renamed", "Counter", []), ("web-started", "Counter", []), ("web-serial", "Solo", []), ("web-unary", "Fresh", []), ("crew", "Counter", []), ("web-v2", "Counter", ["--key-argument", "1"])
            })
            {
                await app.Deploy(1, "stage", cohort, ["--image", app.Image(image), "--sha256", app.Digests(image), .. options]);
                Same((await app.Inspect(cohort))["candidate"], "none", image);
            }
            // A new field starts from its literal, but the old version has no place for it.
            await app.Stage(0, "web-more", "Counter");
            await app.Traffic(1, "50", "Counter");
            await app.Deploy(1, "canary", "Counter", "--steps", "100", "--samples", "1", "--step-timeout", "60");
            Same(Sorted(await Ask(client, 4)), "v1 2 started,v1 2 started,v1 2 started,v1 2 started", "nothing changed");
            await app.Traffic(0, "100", "Counter");
            await Settled(app, "Counter", "4 4 0 0");
            await app.Traffic(1, "0", "Counter");
            await app.Deploy(0, "promote", "Counter");
            Same(Sorted(await Ask(client, 4)), "v3 3 started 41,v3 3 started 41,v3 3 started 41,v3 3 started 41", "one way");
            await Finish(app);
        }),
        ("a busy web worker is tried again", "web", 20, async app =>
        {
            using var client = new WebClient(Port(app));
            await Ask(client, 1, "/solo");
            var more = new TaskCompletionSource();
            Task<(int Status, string Body)[]> answers = During(app, "/solo", 4, more.Task);
            await app.Stage(0, "web-v2", "Solo");
            await app.Traffic(0, "100", "Solo");
            more.SetResult();
            Counted((await answers).Select(answer => answer.Body), 1, 1, 2);
            await Settled(app, "Solo", "1 1 0 0");
            await app.Deploy(0, "promote", "Solo");
            Same((await Ask(client, 1, "/solo"))[0], $"v2 solo {(await answers).Length + 2}", "after");
            await Finish(app);
        }),
        ("promoted web versions survive a restart", "web", 30000, other => DeployScenarios.WithStore(async (store, start) =>
        {
            await start("web", 50, async app =>
            {
                await app.Stage(0, "web-v2", "Counter");
                await app.Traffic(0, "100", "Counter");
                await app.Deploy(0, "promote", "Counter");
                await Finish(app);
            });
            await start("web", 50, async app =>
            {
                using var client = new WebClient(Port(app));
                Same(Sorted(await Ask(client, 4)), "v2 1 started,v2 1 started,v2 1 started,v2 1 started", "the next process");
                Same((await Ask(client, 1, "/fresh"))[0], "v1 fresh", "another actor");
                Same(Show(await app.Inspect("Counter"), "stable"), app.Digests("web-v2"), "stable");
                await Finish(app);
            });
            await Finish(other);
        }, other.Image)),
    ];
}

using System.Diagnostics;
using System.Globalization;

/// <summary>
/// How long a live actor keeps a message waiting while it gets new code.
///
/// <para>The actor always has one message: the next is sent when the last one is answered. Meanwhile the operator
/// publishes the other version, again and again. Each upgrade gives one sample: how long the first message took that the
/// new code answered. All other messages are the ordinary ones. Times run from the sending of a message to the line that
/// the actor prints, so they include two pipes and this program, and a pause much shorter than an ordinary message cannot
/// be seen. This is a measurement and not a test: it only fails if an upgrade or a message does.</para>
/// </summary>
internal static class Pause
{
    private static readonly (string Name, string Version, int Doublings)[] Cases =
    [
        ("new code, same state", "same", 0),
        ("migration, 4 bytes of text", "other", 0),
        ("migration, 1 MiB of text", "other", 18),
        ("migration, 8 MiB of text", "other", 21),
    ];

    internal static async Task<int> RunAsync(string images, int rounds)
    {
        string Image(string name) => Path.Combine(images, name + ".net", "Program.dll");
        Console.WriteLine($"{"microseconds",-30}{"ordinary median",16}{"ordinary p99",16}{"first median",16}{"first p99",16}{"first max",16}");
        foreach (var (name, version, doublings) in Cases)
        {
            await using App app = await App.StartAsync(Image("store"));
            int answers = 0;
            async Task<string> Answer(string line)
            {
                int from = answers;
                string? found = null;
                app.Send(line);
                await app.Until("no answer", () => (found = app.Lines.Where(text => text.StartsWith("v1 ", StringComparison.Ordinal) || text.StartsWith("v2 ", StringComparison.Ordinal)).ElementAtOrDefault(from)) is not null);
                answers++;
                return found!;
            }
            for (int i = 0; i < doublings; i++) await Answer("double");
            string next = await app.Load(Image(version));
            long actor = (await app.Actor("Store")).Id;
            List<double> ordinary = [], first = [];
            async Task<bool> Timed(string now, bool counts)
            {
                long began = Stopwatch.GetTimestamp();
                bool switched = (await Answer("show")).StartsWith(now, StringComparison.Ordinal);
                double took = Stopwatch.GetElapsedTime(began).TotalMicroseconds;
                if (counts) (switched ? first : ordinary).Add(took);
                return switched;
            }
            for (int round = 0; round < rounds + 20; round++)
            {
                string now = round % 2 == 0 ? "v2" : "v1";
                for (int i = 0; i < 5; i++) await Timed(now, round >= 20);
                Task<string> published = app.Publish(actor, round % 2 == 0 ? next : "1", round);
                while (!await Timed(now, round >= 20)) { }
                Scenarios.Same(await published, $"Committed {round + 1}", name);
            }
            await app.Finish();
            ordinary.Sort(); first.Sort();
            static double At(List<double> sorted, double share) => sorted.Count == 0 ? double.NaN : sorted[Math.Min(sorted.Count - 1, (int)(sorted.Count * share))];
            Console.WriteLine(string.Create(CultureInfo.InvariantCulture,
                $"{name,-30}{At(ordinary, 0.5),16:0}{At(ordinary, 0.99),16:0}{At(first, 0.5),16:0}{At(first, 0.99),16:0}{first[^1],16:0}"));
        }
        return 0;
    }
}

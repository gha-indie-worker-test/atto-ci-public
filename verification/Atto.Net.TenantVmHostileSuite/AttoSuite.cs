// The shared suite of compiled .atto actors (tests/tenant-vm/atto-suite in atto-source.llvm), run from .NET.
using System.Buffers.Binary;
using System.Globalization;
using System.Text.Json;
using Atto.Net.Tenancy;

internal sealed class AttoSuite(TenantVMHost host)
{
    private const int Tenants = 20;
    private sealed record Case(string Name, TenantGuest Guest, int Kind, TimeSpan Deadline, byte[][] Messages, string[] Answers, string End);
    private int _failures;

    public static int Run(string corePath, string folder, string casesPath)
    {
        using var host = new TenantVMHost(corePath, 8, 1000);
        return new AttoSuite(host).RunAll(folder, casesPath);
    }

    private TenantGuest Load(string folder, string name)
    {
        string guest = Path.Combine(folder, "atto_" + name);
        using JsonDocument manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(guest, "manifest.json")));
        string library = manifest.RootElement.GetProperty("library").GetString()!, digest = manifest.RootElement.GetProperty("sha256").GetString()!;
        return host.LoadGuest(Path.Combine(guest, library), digest, GuestTrust.Reviewed);
    }

    private static byte[] Message(string text)
    {
        if (text == "empty") return [];
        if (text.StartsWith("bytes:", StringComparison.Ordinal)) return new byte[int.Parse(text.AsSpan(6), CultureInfo.InvariantCulture)];
        byte[] message = new byte[8];
        BinaryPrimitives.WriteInt64LittleEndian(message, long.Parse(text, CultureInfo.InvariantCulture));
        return message;
    }

    private Case[] ReadCases(string folder, string path)
    {
        Case[] cases = File.ReadLines(path).Where(line => line.Length != 0 && line[0] != '#').Select(line =>
        {
            string[] c = line.Split('\t');
            if (c.Length != 7) throw new FormatException("bad case: " + line);
            var read = new Case(c[0], Load(folder, c[1]), int.Parse(c[2], CultureInfo.InvariantCulture),
                TimeSpan.FromMilliseconds(int.Parse(c[3], CultureInfo.InvariantCulture)), [.. c[4].Split(' ').Select(Message)], c[5].Split(' '), c[6]);
            return read.Messages.Length == read.Answers.Length ? read : throw new FormatException("not one answer for each message: " + line);
        }).ToArray();
        return cases.Length != 0 ? cases : throw new FormatException("no cases");
    }

    private bool Check(string what, string got, string want)
    {
        if (got == want) return true;
        Console.Error.WriteLine($"  FAIL {what} is {got}, want {want}");
        Interlocked.Increment(ref _failures);
        return false;
    }

    private static string Describe(TenantVMStatus status, ReadOnlySpan<byte> reply) =>
        status != TenantVMStatus.Ok ? status.ToString()
        : reply.Length == 8 ? BinaryPrimitives.ReadInt64LittleEndian(reply).ToString(CultureInfo.InvariantCulture)
        : reply.Length + " bytes";

    private async Task<bool> RunCase(Case c, int number, bool async)
    {
        using TenantVM vm = host.Open($"{c.Name}.{number}", c.Guest, c.Deadline);
        using TenantActor actor = vm.Spawn(c.Kind);
        string[] got = new string[c.Messages.Length];
        if (async)
        {
            Task<TenantTurn>[] turns = [.. c.Messages.Select(message => actor.CallAsync(message))];
            for (int i = 0; i < turns.Length; ++i)
            {
                TenantTurn turn = await turns[i];
                got[i] = Describe(turn.Status, turn.Reply);
            }
        }
        else
        {
            byte[] reply = new byte[8];
            for (int i = 0; i < got.Length; ++i)
            {
                TenantVMStatus status = actor.Call(c.Messages[i], reply, out int length);
                got[i] = Describe(status, reply.AsSpan(0, Math.Min(length, 8)));
            }
        }
        bool ok = true;
        for (int i = 0; i < got.Length; ++i) ok &= Check($"{c.Name}: answer {i + 1}", got[i], c.Answers[i]);
        vm.BeginShutdown();
        ok &= Check($"{c.Name}: the end", vm.WaitClosed().ToString(), c.End);
        TenantUsage usage = vm.Usage;
        // An actor that no case asks about can have restarted too.
        bool counted = usage.ActorRestarts >= (ulong)c.Answers.Count(answer => answer == "ActorRestarted")
            && usage.ActorsTerminated == (c.Answers.Contains("ActorTerminated") ? 1u : 0u) && usage.LiveActors == 0;
        return ok & Check($"{c.Name}: the usage", counted ? "right" : usage.ToString(), "right");
    }

    private int RunAll(string folder, string casesPath)
    {
        Case[] cases = ReadCases(folder, casesPath);
        foreach (Case c in cases) Console.WriteLine($"  {c.Name,-28} {(RunCase(c, 0, false).Result ? "ok" : "FAILED")}");
        // Threads of their own, because the blocking turns would otherwise starve the thread pool.
        Task[] all = [.. from c in cases from number in Enumerable.Range(0, Tenants) select Task.Factory.StartNew(() =>
        {
            RunCase(c, number, false).Wait();
            if (c.Answers.All(answer => long.TryParse(answer, CultureInfo.InvariantCulture, out _))) RunCase(c, number + Tenants, true).Wait();
        }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default)];
        Task.WaitAll(all);
        foreach (Case c in cases) c.Guest.Dispose();
        Console.WriteLine(_failures == 0 ? $"ATTO_SUITE_PASS: {cases.Length} cases, then {all.Length} tenants at once" : $"ATTO_SUITE_FAIL: {_failures}");
        return _failures == 0 ? 0 : 1;
    }
}

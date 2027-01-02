// The shared suite of compiled .atto actors (tests/tenant-vm/atto-suite in atto-source.llvm), run from .NET.
using System.Buffers.Binary;
using System.Globalization;
using System.Text.Json;
using Atto.Net.Tenancy;

internal sealed class AttoSuite(TenantVMHost host)
{
    private const int Tenants = 20;
    // Types is null if the actors take plain integers.
    private sealed record Case(string Name, TenantGuest Guest, ActorTypes? Types, int Kind, TimeSpan Deadline, byte[][] Messages, string[] Answers, string End);
    private int _failures;

    public static int Run(string corePath, string folder, string casesPath)
    {
        using var host = new TenantVMHost(corePath, 8, 1000);
        return new AttoSuite(host).RunAll(folder, casesPath);
    }

    private (TenantGuest Guest, ActorTypes? Types) Load(string folder, string name)
    {
        string guest = Path.Combine(folder, "atto_" + name);
        using JsonDocument manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(guest, "manifest.json")));
        string library = manifest.RootElement.GetProperty("library").GetString()!, digest = manifest.RootElement.GetProperty("sha256").GetString()!;
        TenantGuest loaded = host.LoadGuest(Path.Combine(guest, library), digest, GuestTrust.Reviewed);
        string actors = Path.Combine(guest, "actors.json");
        return (loaded, File.Exists(actors) ? host.ReadActorTypes(File.ReadAllText(actors), digest) : null);
    }

    private static byte[] Message(ActorTypes? types, int kind, string text)
    {
        if (text == "empty") return [];
        if (text.StartsWith("hex:", StringComparison.Ordinal)) return Convert.FromHexString(text.AsSpan(4));
        if (text.StartsWith("bytes:", StringComparison.Ordinal)) return new byte[int.Parse(text.AsSpan(6), CultureInfo.InvariantCulture)];
        if (types is not null)
            return text.StartsWith("init:", StringComparison.Ordinal) ? types.Arguments(kind, text[5..]) : types.Message(kind, text);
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
            (TenantGuest guest, ActorTypes? types) = Load(folder, c[1]);
            int kind = int.Parse(c[2], CultureInfo.InvariantCulture);
            var read = new Case(c[0], guest, types, kind, TimeSpan.FromMilliseconds(int.Parse(c[3], CultureInfo.InvariantCulture)),
                [.. c[4].Split(' ').Select(text => Message(types, kind, text))], c[5].Split(' '), c[6]);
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

    // `want` says in which form.
    private static string Describe(Case c, TenantVMStatus status, byte[] reply, string want)
    {
        if (status != TenantVMStatus.Ok) return status.ToString();
        if (want.StartsWith("hex:", StringComparison.Ordinal)) return "hex:" + Convert.ToHexStringLower(reply);
        if (c.Types is null)
            return reply.Length == 8 ? BinaryPrimitives.ReadInt64LittleEndian(reply).ToString(CultureInfo.InvariantCulture) : reply.Length + " bytes";
        if (reply.Length == 0) return "empty";
        try { return c.Types.Reply(c.Kind, reply); }
        catch (ValueRefusedException error) { return error.Message; }
    }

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
                got[i] = Describe(c, turn.Status, turn.Reply, c.Answers[i]);
            }
        }
        else
        {
            byte[] reply = new byte[4096];
            for (int i = 0; i < got.Length; ++i)
            {
                TenantVMStatus status = actor.Call(c.Messages[i], reply, out int length);
                got[i] = Describe(c, status, reply[..Math.Min(length, reply.Length)], c.Answers[i]);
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
            if (!c.Answers.Any(answer => char.IsAsciiLetterUpper(answer[0]))) RunCase(c, number + Tenants, true).Wait(); // only replies
        }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default)];
        Task.WaitAll(all);
        foreach (Case c in cases)
        {
            c.Types?.Dispose();
            c.Guest.Dispose();
        }
        Console.WriteLine(_failures == 0 ? $"ATTO_SUITE_PASS: {cases.Length} cases, then {all.Length} tenants at once" : $"ATTO_SUITE_FAIL: {_failures}");
        return _failures == 0 ? 0 : 1;
    }
}

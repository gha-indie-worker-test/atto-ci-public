// Compiles an .atto file and runs one of its actors in a tenant VM inside this process.
// The Rust and Java compilers have the same command, with the same arguments and the same output.
using System.Buffers.Binary;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Atto.Net.Tenancy;

Options options;
try
{
    options = Options.Read(args);
}
catch (FormatException error)
{
    Console.Error.WriteLine(error.Message + "\n" + Options.Usage);
    return 2;
}
try
{
    return Run(options) ? 0 : 1;
}
catch (FormatException error) // a message that the actor does not take
{
    Console.Error.WriteLine(error.Message + "\n" + Options.Usage);
    return 2;
}
catch (Exception error) when (error is not OutOfMemoryException)
{
    Console.Error.WriteLine("REFUSED: " + error.Message);
    return 3;
}

// Returns whether every message was answered.
static bool Run(Options options)
{
    DirectoryInfo folder = Directory.CreateTempSubdirectory("atto-tenant-run-"); // only this user can enter it
    try
    {
        (string library, string sha256) = Build(options, folder.FullName);
        using var host = new TenantVMHost(options.Core, 1, 1);
        using TenantGuest guest = host.LoadGuest(library, sha256, GuestTrust.Reviewed);
        using ActorTypes? types = ReadTypes(host, folder.FullName, sha256);
        using TenantVM vm = host.Open("run", guest, options.Deadline);
        using TenantActor actor = vm.Spawn(options.Kind);
        byte[][] messages = [.. options.Messages.Select(text => Message(types, options.Kind, text))];
        bool answered = true;
        foreach (byte[] message in messages)
        {
            TenantTurn turn = actor.CallAsync(message).GetAwaiter().GetResult();
            answered &= turn.Status == TenantVMStatus.Ok;
            Console.WriteLine(Describe(types, options.Kind, turn));
        }
        vm.BeginShutdown();
        TenantVMEnd end = vm.WaitClosed();
        Console.WriteLine("end: " + end);
        return answered && end == TenantVMEnd.None;
    }
    finally
    {
        folder.Delete(recursive: true);
    }
}

// Null if the actors take plain integers.
static ActorTypes? ReadTypes(TenantVMHost host, string folder, string sha256)
{
    string path = Path.Combine(folder, "actors.json");
    if (!File.Exists(path)) return null;
    try { return host.ReadActorTypes(File.ReadAllText(path), sha256); }
    catch (ValueRefusedException error) { throw new InvalidDataException("actors.json: " + error.Message, error); }
}

static byte[] Message(ActorTypes? types, int kind, string text)
{
    if (text == "empty") return [];
    if (text.StartsWith("bytes:", StringComparison.Ordinal)
        && ushort.TryParse(text.AsSpan(6), NumberStyles.None, CultureInfo.InvariantCulture, out ushort length)) return new byte[length];
    if (types is not null)
    {
        try { return text.StartsWith("init:", StringComparison.Ordinal) ? types.Arguments(kind, text[5..]) : types.Message(kind, text); }
        catch (ValueRefusedException error) { throw new FormatException($"not a message: {text}\n{error.Message}", error); }
    }
    if (!long.TryParse(text, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long value))
        throw new FormatException("not a message: " + text);
    byte[] message = new byte[8];
    BinaryPrimitives.WriteInt64LittleEndian(message, value);
    return message;
}

static string Describe(ActorTypes? types, int kind, TenantTurn turn)
{
    if (turn.Status != TenantVMStatus.Ok) return turn.Status.ToString();
    if (types is null)
        return turn.Reply.Length == 8 ? BinaryPrimitives.ReadInt64LittleEndian(turn.Reply).ToString(CultureInfo.InvariantCulture)
            : turn.Reply.Length + " bytes";
    if (turn.Reply.Length == 0) return "empty";
    try { return types.Reply(kind, turn.Reply); }
    catch (ValueRefusedException error) { return $"{turn.Reply.Length} bytes: {error.Message}"; }
}

// Builds the guest and returns its library and SHA-256.
static (string Library, string Sha256) Build(Options options, string folder)
{
    var start = new ProcessStartInfo(options.LowerGuest) { RedirectStandardInput = true, RedirectStandardOutput = true };
    foreach (string argument in (string[])[options.File, "--out", folder, .. options.LowerOptions]) start.ArgumentList.Add(argument);
    try
    {
        using Process tool = Process.Start(start)!;
        tool.StandardInput.Close();
        tool.StandardOutput.ReadToEnd();
        tool.WaitForExit();
        if (tool.ExitCode != 0) throw new InvalidOperationException(options.File + " was not built");
    }
    catch (Win32Exception error)
    {
        throw new InvalidOperationException($"cannot run {options.LowerGuest}: {error.Message}", error);
    }
    using JsonDocument manifest = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(folder, "manifest.json")));
    string Field(string name) => manifest.RootElement.GetProperty(name).GetString()!;
    return (Path.Combine(folder, Field("library")), Field("sha256"));
}

internal sealed class Options
{
    public const string Usage = """
        usage: atto-tenant-run [options] FILE.atto MESSAGE... [-- OPTIONS FOR atto-lower-guest]

        Compiles FILE.atto, starts one of its actors in a tenant VM and sends it the messages in order. Prints one line for
        each answer and then how the tenant ended. Only for code that you have reviewed: untrusted tenants are not allowed yet.

          MESSAGE             an integer, or empty, or bytes:N for N zero bytes. JSON if the actor takes typed messages, and
                              init:[...] for the actor's arguments, which come first
          --core FILE         libtenantvm, built from tools/tenant-vm in atto-source.llvm (required)
          --kind N            which actor, in source order from 0 (0); the program's main comes after its actors
          --deadline-ms N     CPU time for one message (1000)
          --lower-guest FILE  the build tool from atto-source.llvm, tools/tenant-vm/lower-guest (atto-lower-guest)

        Exit status: 0 every message was answered, 1 one was not, 2 wrong arguments, 3 the program was refused
        """;

    public string File { get; private set; } = "";
    public string Core { get; private set; } = "";
    public string LowerGuest { get; private set; } = "atto-lower-guest";
    public int Kind { get; private set; }
    public TimeSpan Deadline { get; private set; } = TimeSpan.FromSeconds(1);
    public List<string> Messages { get; } = [];
    public string[] LowerOptions { get; private set; } = [];

    public static Options Read(string[] args)
    {
        var options = new Options();
        for (int i = 0; i < args.Length; ++i)
        {
            string argument = args[i];
            if (argument == "--")
            {
                options.LowerOptions = args[(i + 1)..];
                break;
            }
            if (!argument.StartsWith("--", StringComparison.Ordinal))
            {
                if (options.File.Length == 0) options.File = argument;
                else options.Messages.Add(argument);
                continue;
            }
            if (++i == args.Length) throw new FormatException(argument + " needs a value");
            string value = args[i];
            switch (argument)
            {
                case "--core": options.Core = Path.GetFullPath(value); break;
                case "--kind": options.Kind = Number(argument, value); break;
                case "--deadline-ms": options.Deadline = TimeSpan.FromMilliseconds(Number(argument, value)); break;
                case "--lower-guest": options.LowerGuest = value; break;
                default: throw new FormatException("bad option: " + argument);
            }
        }
        if (options.File.Length == 0) throw new FormatException("no file");
        if (options.Core.Length == 0) throw new FormatException("no --core");
        return options;
    }

    private static int Number(string name, string value) =>
        int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out int number) ? number
        : throw new FormatException($"bad number for {name}: {value}");
}

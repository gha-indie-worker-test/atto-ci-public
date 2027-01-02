using System.Diagnostics;
using System.Security.Cryptography;
using Ores.Net.Compiler;

/// <summary>Compiles a program with general or HTTP actors into the file that a
/// running one loads to change their code (`SourceActorImage`). The same source,
/// compiler and SDK give the same bytes, wherever they are.</summary>
internal static class ActorProgramImage
{
    private const string Runtime = "Ores.Net.Runtime.dll", HttpRuntime = "Ores.Net.Runtime.Http.dll";

    /// <returns>The SHA-256 of the image.</returns>
    internal static string Build(string source, string output)
    {
        string directory = Path.GetDirectoryName(Path.GetFullPath(source))!;
        var program = OresStructuredParser.EmitOwnedNominalModules(source, [directory]);
        foreach (string warning in program.Warnings) Console.Error.WriteLine(warning);
        if (program.ActorCode.Length == 0) throw new FormatException("E_UPGRADE_NO_ACTORS: " + source + " has no actors that a running process can take over");
        foreach (string name in new[] { Runtime, HttpRuntime })
            if (!File.Exists(Path.Combine(AppContext.BaseDirectory, name)))
                throw new FormatException($"E_UPGRADE_IMAGE: {name} is not next to this compiler; a native build of it cannot make images");
        // Of the SDK that an operator has, as scripts/compile-shared-program.sh finds it.
        string csharp = Path.Combine(Installed("--list-sdks", ""), "Roslyn", "bincore", "csc.dll"), framework = Installed("--list-runtimes", "Microsoft.NETCore.App ");

        string work = Directory.CreateTempSubdirectory("atto-program-image-").FullName;
        try
        {
            File.WriteAllText(Path.Combine(work, "Program.cs"), program.CSharp);
            // The namespaces that an SDK project imports by default.
            File.WriteAllText(Path.Combine(work, "Usings.cs"), string.Concat(new[] { "System", "System.IO", "System.Linq", "System.Collections.Generic",
                "System.Net.Http", "System.Threading", "System.Threading.Tasks" }.Select(space => $"global using {space};\n")));
            string[] options = ["-nologo", "-noconfig", "-nostdlib", "-target:library", "-optimize", "-unsafe", "-nullable:enable", "-langversion:latest", "-warn:0",
                "-deterministic", $"-pathmap:\"{work}\"=/atto",
                .. Directory.GetFiles(framework, "*.dll").Where(Managed).Order(StringComparer.Ordinal).Select(Reference),
                .. new[] { Runtime, HttpRuntime }.Select(name => Reference(Path.Combine(AppContext.BaseDirectory, name))),
                "-out:AttoActors.dll", "Program.cs", "Usings.cs"];
            File.WriteAllLines(Path.Combine(work, "build.rsp"), options);
            Dotnet(work, csharp, "@build.rsp");
            byte[] image = File.ReadAllBytes(Path.Combine(work, "AttoActors.dll"));
            // Whole or not at all: a process may be told to load it at once.
            string target = Path.GetFullPath(output), next = target + "." + Environment.ProcessId;
            File.WriteAllBytes(next, image);
            File.Move(next, target, overwrite: true);
            return Convert.ToHexStringLower(SHA256.HashData(image));
        }
        finally { Directory.Delete(work, recursive: true); }
    }

    private static readonly string Command = Environment.GetEnvironmentVariable("DOTNET_ROOT") is { Length: > 0 } root &&
        Path.Combine(root, OperatingSystem.IsWindows() ? "dotnet.exe" : "dotnet") is var path && File.Exists(path) ? path : "dotnet";

    private static string Dotnet(string directory, params string[] arguments)
    {
        var start = new ProcessStartInfo(Command, arguments) { WorkingDirectory = directory, RedirectStandardOutput = true };
        using Process process = Process.Start(start)!;
        string said = process.StandardOutput.ReadToEnd();
        process.WaitForExit();
        return process.ExitCode == 0 ? said : throw new FormatException($"E_UPGRADE_IMAGE: {Path.GetFileName(arguments[0])} failed:\n{said}");
    }

    // The newest of this major version, from lines such as `10.0.100 [/usr/share/dotnet/sdk]`.
    private static string Installed(string list, string kind)
    {
        string? found = Dotnet(Environment.CurrentDirectory, list).Split('\n').Select(line => line.Trim())
            .Where(line => line.StartsWith(kind, StringComparison.Ordinal) && line.EndsWith(']')).Select(line => line[kind.Length..].Split(" [", 2))
            .Where(parts => parts.Length == 2 && Version.TryParse(parts[0].Split('-')[0], out Version? version) && version.Major == Environment.Version.Major)
            .OrderBy(parts => Version.Parse(parts[0].Split('-')[0])).Select(parts => Path.Combine(parts[1][..^1], parts[0])).LastOrDefault();
        return found ?? throw new FormatException($"E_UPGRADE_IMAGE: building an image needs the .NET {Environment.Version.Major} SDK");
    }

    private static string Reference(string path) => $"-r:\"{path}\"";

    private static bool Managed(string path)
    {
        string name = Path.GetFileName(path);
        return !name.EndsWith(".Native.dll", StringComparison.Ordinal) &&
            (name.StartsWith("System", StringComparison.Ordinal) || name.StartsWith("Microsoft", StringComparison.Ordinal) || name is "mscorlib.dll" or "netstandard.dll");
    }
}

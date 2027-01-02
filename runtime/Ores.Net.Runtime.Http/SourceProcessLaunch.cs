using Microsoft.Win32.SafeHandles;
using System.Runtime.InteropServices;

namespace Ores.Net.Runtime.Http;

/// <summary>Trusted launch snapshot for the bounded source CLI profile.
/// Application arguments after the separator cannot grant file authority.
/// The granted objects are exact regular paths opened without following
/// symbolic links in any component.</summary>
public static class SourceProcessLaunch
{
    private sealed record LaunchPolicy(string Root, string[] Arguments, HashSet<string> Allowed, HashSet<string> Denied, HashSet<string> Listen, HashSet<string> Connect, SourceFileGrants Files);
    private static readonly Lazy<LaunchPolicy> Policy = new(ParseLaunch);
    internal static SourceFileGrants Files => Policy.Value.Files;
    public static long ArgumentCount => Policy.Value.Arguments.LongLength;
    public static string Argument(long index) => index >= 0 && index < ArgumentCount
        ? Policy.Value.Arguments[(int)index] : throw new IndexOutOfRangeException("process argument index");

    private static LaunchPolicy ParseLaunch()
    {
        string root = Directory.GetCurrentDirectory();
        string[] arguments = Environment.GetCommandLineArgs()[1..];
        int separator = Array.IndexOf(arguments, "--");
        var allowed = new HashSet<string>(StringComparer.Ordinal);
        var denied = new HashSet<string>(StringComparer.Ordinal);
        var listen = new HashSet<string>(StringComparer.Ordinal);
        var connect = new HashSet<string>(StringComparer.Ordinal);
        List<string> allowRead = [], allowWrite = [], denyRead = [], denyWrite = [];
        var files = new SourceFileGrants(root, allowRead, allowWrite, denyRead, denyWrite);
        bool optionsOnly = separator < 0 && arguments.Length > 0 && arguments.All(IsPermission);
        if (separator < 0 && !optionsOnly) return new(root, arguments, allowed, denied, listen, connect, files);
        if (optionsOnly) separator = arguments.Length;
        for (int at = 0; at < separator; at++)
        {
            string option = arguments[at];
            string flag, scope;
            int equals = option.IndexOf('=');
            if (equals >= 0)
            {
                flag = option[..equals];
                scope = option[(equals + 1)..];
            }
            else
            {
                flag = option;
                // Without a list these three are about every file.
                if (flag is "--allow-write" or "--deny-read" or "--deny-write")
                {
                    (flag == "--allow-write" ? allowWrite : flag == "--deny-read" ? denyRead : denyWrite).Add("*");
                    if (flag == "--deny-read") denied.Add(Everything);
                    continue;
                }
                if (++at >= separator) throw new ArgumentException("A read grant requires an exact path");
                scope = arguments[at];
            }
            if (flag is "--allow-net" or "--allow-net-listen" or "--allow-net-connect")
            {
                var endpoint = ParseEndpoint(scope);
                (flag == "--allow-net-connect" ? connect : listen).Add(endpoint);
                continue;
            }
            // An exact path is enough for a tail or a database; std.fs also takes what is beneath a folder.
            (HashSet<string>? exact, List<string> beneath) = flag switch
            {
                "--allow-read" => (allowed, allowRead),
                "--deny-read" => (denied, denyRead),
                "--allow-write" => ((HashSet<string>?)null, allowWrite),
                "--deny-write" => (null, denyWrite),
                _ => throw new ArgumentException("Unsupported source CLI launcher permission option")
            };
            foreach (string path in scope.Split(','))
            {
                string full = Path.TrimEndingDirectorySeparator(Normalize(path, root));
                exact?.Add(full);
                string folder = Path.EndsInDirectorySeparator(root) ? root : root + "/";
                if (full == root) beneath.Add("*");
                // A path outside the working folder is one that std.fs never reaches.
                else if (full.StartsWith(folder, StringComparison.Ordinal)) beneath.Add(full[folder.Length..]);
            }
        }
        return new(root, optionsOnly ? [] : arguments[(separator + 1)..], allowed, denied, listen, connect, files);
    }

    private const string Everything = "*";
    private static bool IsPermission(string argument) => argument.StartsWith("--allow-net", StringComparison.Ordinal) ||
        argument.Split('=', 2)[0] is "--allow-write" or "--deny-read" or "--deny-write" || argument.StartsWith("--allow-read=", StringComparison.Ordinal);

    internal static string ParseEndpoint(string scope)
    {
        if (!scope.StartsWith("127.0.0.1:", StringComparison.Ordinal) ||
            !int.TryParse(scope.AsSpan(10), System.Globalization.NumberStyles.None,
                System.Globalization.CultureInfo.InvariantCulture, out int port) ||
            port is < 0 or > 65535 || scope != $"127.0.0.1:{port}")
            throw new UnauthorizedAccessException("Invalid numeric loopback network scope");
        return scope;
    }

    internal static bool CanConnect(string endpoint) => Policy.Value.Connect.Contains(endpoint);

    internal static void AuthorizeListen(string address, long port, bool required)
    {
        var policy = Policy.Value;
        if ((required || policy.Listen.Count != 0) &&
            !policy.Listen.Contains($"{address}:{port}"))
            throw GuestResults.Throw(new GuestError("PermissionError", "Source listener was not granted"));
    }

    private static string Normalize(string path, string root)
    {
        ArgumentNullException.ThrowIfNull(path);
        if (path.Length is < 1 or > 4096 || path.Contains('\0') || path.Split('/').Contains("..", StringComparer.Ordinal))
            throw new UnauthorizedAccessException("Invalid source file path");
        return Path.GetFullPath(path, root);
    }

    internal static string AuthorizeRead(string path)
    {
        LaunchPolicy policy = Policy.Value;
        string authorized = Normalize(path, policy.Root);
        if (!policy.Allowed.Contains(authorized) || policy.Denied.Contains(authorized) || policy.Denied.Contains(Everything))
            throw new UnauthorizedAccessException("Source file read was not granted");
        return authorized;
    }
}

/// <summary>Descriptor-relative regular-file access for exact source grants.
/// File handles remain runtime-owned and no raw descriptor reaches a guest.</summary>
internal static unsafe partial class SourceReadFile
{
    internal readonly record struct Identity(ulong Device, ulong Inode);

    internal static SafeFileHandle Open(string path, out Identity identity)
    {
        string authorized = SourceProcessLaunch.AuthorizeRead(path);
        bool darwin = OperatingSystem.IsMacOS();
        if (!darwin && !OperatingSystem.IsLinux())
            throw new PlatformNotSupportedException("Source file admission requires POSIX descriptors");
        // Linux arm64 does not share the x86-64 values of these two flags.
        bool arm = RuntimeInformation.ProcessArchitecture == Architecture.Arm64;
        int directory = darwin ? 0x100000 : arm ? 0x4000 : 0x10000;
        int nofollow = darwin ? 0x100 : arm ? 0x8000 : 0x20000;
        int nonblock = darwin ? 0x4 : 0x800;
        int cloexec = darwin ? 0x1000000 : 0x80000;
        string[] parts = authorized.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0 || parts.Length > 128) throw new UnauthorizedAccessException("Invalid source file path");
        SafeFileHandle current = OpenAtChecked(-1, "/", directory | nofollow | cloexec);
        try
        {
            for (int at = 0; at < parts.Length - 1; at++)
            {
                SafeFileHandle next = OpenAtChecked(current.DangerousGetHandle().ToInt32(), parts[at], directory | nofollow | cloexec);
                current.Dispose();
                current = next;
            }
            SafeFileHandle file = OpenAtChecked(current.DangerousGetHandle().ToInt32(), parts[^1], nofollow | nonblock | cloexec);
            try
            {
                identity = Identify(file);
                return file;
            }
            catch { file.Dispose(); throw; }
        }
        finally { current.Dispose(); }
    }

    private static SafeFileHandle OpenAtChecked(int directory, string component, int flags)
    {
        int fd = OpenAt(directory, component, flags);
        if (fd < 0) throw new IOException("Unable to open an authorized source file component");
        return new SafeFileHandle(new IntPtr(fd), ownsHandle: true);
    }

    internal static Identity Identify(SafeFileHandle handle)
    {
        // These are the platform stat ABI layouts for the source CLI profile.
        // Unsupported architectures fail before inspecting the buffer.
        bool darwin = OperatingSystem.IsMacOS();
        Architecture architecture = RuntimeInformation.ProcessArchitecture;
        if (architecture is not (Architecture.X64 or Architecture.Arm64) ||
            (!darwin && !OperatingSystem.IsLinux()))
            throw new PlatformNotSupportedException("Unsupported source stat ABI");
        byte* data = stackalloc byte[256];
        if (Fstat(handle.DangerousGetHandle().ToInt32(), data) != 0)
            throw new IOException("Unable to inspect authorized source file");
        uint mode;
        ulong links, device;
        if (darwin)
        {
            device = *(uint*)data;
            mode = *(ushort*)(data + 4);
            links = *(ushort*)(data + 6);
        }
        else if (architecture == Architecture.X64)
        {
            device = *(ulong*)data;
            links = *(ulong*)(data + 16);
            mode = *(uint*)(data + 24);
        }
        else
        {
            device = *(ulong*)data;
            mode = *(uint*)(data + 16);
            links = *(uint*)(data + 20);
        }
        if ((mode & 0xF000) != 0x8000 || links != 1)
            throw new UnauthorizedAccessException("Source read requires a regular singly linked file");
        return new Identity(device, *(ulong*)(data + 8));
    }

    [LibraryImport("libc", EntryPoint = "openat", SetLastError = true, StringMarshalling = StringMarshalling.Utf8)]
    private static partial int OpenAt(int directory, string path, int flags);
    // Intel Macs keep the record of an older system under the plain name.
    private static int Fstat(int file, byte* data) => OperatingSystem.IsMacOS() && RuntimeInformation.ProcessArchitecture == Architecture.X64
        ? FstatOnIntelMac(file, data) : FstatPlain(file, data);
    [LibraryImport("libc", EntryPoint = "fstat", SetLastError = true)]
    private static partial int FstatPlain(int file, byte* data);
    [LibraryImport("libc", EntryPoint = "fstat$INODE64", SetLastError = true)]
    private static partial int FstatOnIntelMac(int file, byte* data);
}

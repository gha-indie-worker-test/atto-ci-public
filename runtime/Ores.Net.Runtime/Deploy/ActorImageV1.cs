using System.Buffers.Binary;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// One source actor compiled ahead of time into its own native shared library,
/// loaded into a running program to upgrade its actors (atto-spec ch. 27,
/// section 3.0). Loading compiles nothing, so it works under NativeAOT and
/// without a JIT.
///
/// <para>The image has no .NET runtime, garbage collector or thread of its
/// own, and it cannot call back into the program. Its functions are pure: the
/// program copies the actor's state in, and stores what comes back through the
/// same checks as code linked into it.</para>
///
/// <para>The SHA-256 the operator names proves which image it is, not that it
/// is safe. An image is trusted code with the authority of the process. Tenant
/// code must not be loaded this way.</para>
///
/// <para>The library stays loaded while any route, cohort or caller can still
/// reach the generation, and is unloaded by the garbage collector after that.
/// There is no manual unload, so code cannot be unloaded under a live
/// actor.</para>
/// </summary>
public sealed class ActorImageV1
{
    /// <summary>First line of an image's description. It names the whole contract.</summary>
    public const string Header = "atto.net.actor.image.v1";
    /// <summary>
    /// <c>const char *(int64_t *length)</c>. One line each: header, state,
    /// defaults, fields a live actor may start from their default, protocol,
    /// control, then <c>upgrade|from fields|to fields</c> or
    /// <c>downgrade|from fields|to fields</c> for every migration block.
    /// </summary>
    public const string DescribeSymbol = "atto_net_actor_image_describe_v1";
    /// <summary><c>int (int64_t *state, int64_t mail, int64_t *reply)</c>: one message; see <see cref="Check"/>.</summary>
    public const string ReceiveSymbol = "atto_net_actor_image_receive_v1";
    /// <summary><c>int (int64_t block, const int64_t *from, int64_t *to)</c>: run one migration block.</summary>
    public const string MigrateSymbol = "atto_net_actor_image_migrate_v1";

    private const int MaxBytes = 16 << 20;
    private const int MaxDescription = 1 << 16;
    private const int MaxFields = 16;

    private readonly nint _library;
    private readonly nint _receive;
    private readonly nint _migrate;
    private bool[] _isInt = [];

    private ActorImageV1(nint library, nint receive, nint migrate)
    {
        _library = library;
        _receive = receive;
        _migrate = migrate;
    }

    ~ActorImageV1() => NativeLibrary.Free(_library);

    /// <summary>
    /// Load the image at <paramref name="path"/>, or throw
    /// <see cref="InvalidDataException"/> before any actor changes. Pass the
    /// result to <see cref="ActorCodeRouteV1.Upgrade"/> or a cohort. File reads
    /// and writes are asynchronous; mapping the small library is not.
    /// </summary>
    /// <param name="path">The file scripts/build-actor-image.sh wrote.</param>
    /// <param name="expectedSha256">Its SHA-256 in lowercase hexadecimal.</param>
    /// <param name="cancellation">Stops before the library is loaded.</param>
    public static async Task<ActorCodeGenerationV1> LoadAsync(string path, string expectedSha256,
        CancellationToken cancellation = default)
    {
        ArgumentNullException.ThrowIfNull(path);
        ArgumentNullException.ThrowIfNull(expectedSha256);
        if (OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("actor images are built for Linux and macOS only");
        var bytes = await ReadBoundedAsync(path, cancellation).ConfigureAwait(false);
        var sha256 = Convert.ToHexStringLower(SHA256.HashData(bytes));
        if (!string.Equals(sha256, expectedSha256, StringComparison.Ordinal))
            throw Refused($"SHA-256 is {sha256}, expected {expectedSha256}");
        if (IsCutElf(bytes)) throw Refused("not a native library for this system: the file is cut short");
        return Open(await LoadPrivateCopyAsync(bytes, cancellation).ConfigureAwait(false), sha256);
    }

    private static unsafe ActorCodeGenerationV1 Open(nint library, string sha256)
    {
        if (!NativeLibrary.TryGetExport(library, DescribeSymbol, out var describe) ||
            !NativeLibrary.TryGetExport(library, ReceiveSymbol, out var receive) ||
            !NativeLibrary.TryGetExport(library, MigrateSymbol, out var migrate))
        {
            NativeLibrary.Free(library);
            throw Refused("not a v1 actor image");
        }
        // From here the finalizer frees the library, also when the image is refused.
        var image = new ActorImageV1(library, receive, migrate);
        long length;
        var text = ((delegate* unmanaged[Cdecl]<long*, byte*>)describe)(&length);
        if (text == null || length is < 1 or > MaxDescription) throw Refused("unreadable description");
        var description = Encoding.UTF8.GetString(text, (int)length);
        return image.Generation(description, sha256);
    }

    private ActorCodeGenerationV1 Generation(string description, string sha256)
    {
        var lines = description.Split('\n');
        if (lines.Length < 6 || lines[0] != Header) throw Refused("unknown description");
        var (state, defaults) = (lines[1].Split('|'), lines[2].Split(','));
        // atto.actor.state.v1|Name|0:field:int:mut|...|
        var count = state.Length - 3;
        if (count is < 1 or > MaxFields || state[0] != "atto.actor.state.v1" || state[^1].Length != 0 ||
            defaults.Length != count)
            throw Refused("unreadable state");
        var fields = new OresVmHost.ActorStateField[count];
        var names = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i < count; i++)
        {
            var parts = state[i + 2].Split(':');
            if (parts.Length != 4 || parts[0] != i.ToString(CultureInfo.InvariantCulture) || !names.Add(parts[1]))
                throw Refused($"unreadable state field {i}");
            fields[i] = (parts[2], defaults[i]) switch
            {
                ("int", var value) when long.TryParse(value, NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out var number)
                    => new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: number),
                ("bool", "true" or "false")
                    => new(OresVmHost.ActorStateScalarKind.Boolean, BooleanDefault: defaults[i] == "true"),
                _ => throw Refused($"unreadable default of field {parts[1]}"),
            };
        }
        var layout = ActorCodeRouteV1.LayoutIdentityOf(lines[1], fields) ?? throw Refused("unreadable state");
        var literals = lines[3].Split(',', StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.Ordinal);
        if (!literals.IsSubsetOf(names)) throw Refused("unreadable constant fields");
        List<ActorStateBlockV1> upgrades = [], downgrades = [];
        for (var i = 6; i < lines.Length; i++)
        {
            var parts = lines[i].Split('|');
            if (parts.Length != 3 || parts[0] is not ("upgrade" or "downgrade")) throw Refused("unreadable migration block");
            var (from, to, number) = (parts[1].Split(','), parts[2].Split(','), i - 6);
            if (from.Length > MaxFields || to.Length > MaxFields || !names.SetEquals(parts[0] == "upgrade" ? to : from))
                throw Refused("migration block does not fit the state");
            (parts[0] == "upgrade" ? upgrades : downgrades).Add(new ActorStateBlockV1(from, to, (read, built) =>
            {
                if (read.Length != from.Length || built.Length != to.Length)
                    throw new ArgumentException("migration block called with other fields");
                Migrate(number, read, built);
            }));
        }
        _isInt = Array.ConvertAll(fields, field => field.Kind == OresVmHost.ActorStateScalarKind.Int64);
        return new ActorCodeGenerationV1(sha256, lines[1], layout, lines[4], lines[5], Dispatch, fields, literals,
            upgrades, downgrades);
    }

    // In both calls the library must outlive the call, hence KeepAlive.
    private unsafe long Dispatch(OresVmHost.ActorDispatchScope scope)
    {
        Span<long> before = stackalloc long[_isInt.Length], after = stackalloc long[_isInt.Length];
        for (var i = 0; i < before.Length; i++) before[i] = _isInt[i] ? scope.ReadInt64(i) : 0;
        before.CopyTo(after);
        long reply;
        fixed (long* state = after)
            Check(((delegate* unmanaged[Cdecl]<long*, long, long*, int>)_receive)(state, scope.Mail, &reply));
        GC.KeepAlive(this);
        // Reached only if the whole turn succeeded, so a turn that fails stores nothing.
        for (var i = 0; i < before.Length; i++)
            if (after[i] != before[i]) scope.WriteInt64(i, after[i]);
        return reply;
    }

    private unsafe void Migrate(int block, ReadOnlySpan<long> read, Span<long> built)
    {
        fixed (long* from = read, to = built)
            Check(((delegate* unmanaged[Cdecl]<long, long*, long*, int>)_migrate)(block, from, to));
        GC.KeepAlive(this);
    }

    /// <summary>Throw what the same code linked into the program would have thrown.</summary>
    private static void Check(int status)
    {
        switch (status)
        {
            case 0: return;
            case 1: throw new OverflowException("integer overflow in a loaded actor");
            case 2: throw new DivideByZeroException("integer division by zero in a loaded actor");
            default: throw new InvalidOperationException($"loaded actor failed with status {status}");
        }
    }

    private static async Task<byte[]> ReadBoundedAsync(string path, CancellationToken cancellation)
    {
        using var file = File.OpenHandle(path, options: FileOptions.Asynchronous | FileOptions.SequentialScan);
        var bytes = new byte[65536];
        for (var length = 0; ;)
        {
            var read = await RandomAccess.ReadAsync(file, bytes.AsMemory(length), length, cancellation).ConfigureAwait(false);
            if (read == 0) return bytes[..length];
            length += read;
            if (length > MaxBytes) throw Refused($"larger than {MaxBytes} bytes");
            if (length == bytes.Length) Array.Resize(ref bytes, length * 2);
        }
    }

    /// <summary>
    /// Linux maps an ELF file without comparing its segments with the file's
    /// length, and then kills the process when it reads past the end.
    /// </summary>
    private static bool IsCutElf(ReadOnlySpan<byte> file)
    {
        if (!file.StartsWith("\u007fELF\u0002\u0001"u8)) return false; // not 64-bit little-endian ELF: the system decides
        if (file.Length < 64) return true;
        var table = BinaryPrimitives.ReadUInt64LittleEndian(file[32..]);
        int size = BinaryPrimitives.ReadUInt16LittleEndian(file[54..]), count = BinaryPrimitives.ReadUInt16LittleEndian(file[56..]);
        var length = (ulong)file.Length;
        if (size < 56 || table > length || (ulong)(size * count) > length - table) return true;
        for (var i = 0; i < count; i++)
        {
            var segment = file[((int)table + i * size)..];
            var offset = BinaryPrimitives.ReadUInt64LittleEndian(segment[8..]);
            if (offset > length || BinaryPrimitives.ReadUInt64LittleEndian(segment[32..]) > length - offset) return true;
        }
        return false;
    }

    /// <summary>Load exactly the checked bytes, so replacing the operator's file has no effect.</summary>
    private static async Task<nint> LoadPrivateCopyAsync(byte[] bytes, CancellationToken cancellation)
    {
        var folder = Directory.CreateTempSubdirectory("atto-actor-image-"); // only this user can open it
        try
        {
            var copy = Path.Combine(folder.FullName, "image");
            using (var file = File.OpenHandle(copy, FileMode.CreateNew, FileAccess.Write, options: FileOptions.Asynchronous))
                await RandomAccess.WriteAsync(file, bytes, 0, cancellation).ConfigureAwait(false);
            return NativeLibrary.Load(copy);
        }
        catch (Exception failure) when (failure is DllNotFoundException or BadImageFormatException)
        {
            throw Refused("not a native library for this system: " + failure.Message);
        }
        finally
        {
            folder.Delete(recursive: true); // the mapping does not need the file
        }
    }

    private static InvalidDataException Refused(string reason) => new("E_ACTOR_IMAGE_REFUSED: " + reason);
}

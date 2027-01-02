using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// The files behind a deploy that survives a restart, as atto-source.llvm
/// writes them (AttoDeployStoreV1.h):
///
/// <para><c>COHORT.record</c> says which image the cohort was promoted to.
/// <c>COHORT+SHA256.record</c> names one that is being tried and may have saved state.
/// <c>SHA256.image</c> is a copy of each image that is staged, current or
/// recorded. <c>+image</c> and <c>+record</c> are being written, and a crash may
/// leave them; no cohort has a name with a plus sign. <c>+lock</c> is held for as
/// long as the process uses the directory.</para>
///
/// <para>Files are written through to the disk and then renamed, so a reader sees
/// an old or a new one. The waiting is asynchronous. Calls that write must not
/// overlap.</para>
/// </summary>
internal sealed partial class AttoDeployStoreV1 : IDisposable
{
    /// <summary>The operation that promoted an image: its ID, its kind and the epoch that it expected.</summary>
    internal sealed record Promotion(ulong Namespace, ulong Sequence, string Kind, ulong Epoch);

    /// <param name="Build">The build of the program that the image was promoted on.</param>
    /// <param name="Starts">Starts with this image since the last good one.</param>
    /// <param name="Signature">Empty if nobody had to sign the image.</param>
    /// <param name="By">Null if it is not known.</param>
    internal sealed record Promoted(string Build, string Type, string Sha256, ulong Starts, string Signature, Promotion? By)
    {
        internal string Text => string.Create(CultureInfo.InvariantCulture,
            $"atto-deploy-record/1\nbase\t{Build}\ntype\t{Type}\nimage\t{Sha256}\nstarts\t{Starts}\n{(Signature.Length == 0 ? "" : $"signature\t{Signature}\n")}{(By is null ? "" : $"operation\t{By.Namespace}:{By.Sequence}\t{By.Kind}\t{By.Epoch}\n")}end\n");
    }

    private const long MaximumImage = 256L << 20;
    private const int Chunk = 1 << 20, MaximumRecord = 1023;
    private const string Record = ".record", Image = ".image";

    private readonly string _directory;
    private readonly SafeFileHandle _lock;
    private AttoDeployStoreV1(string directory, SafeFileHandle held) { _directory = directory; _lock = held; }

    /// <exception cref="InvalidOperationException">The directory cannot be used, or another process uses it.</exception>
    internal static AttoDeployStoreV1 Open(string directory)
    {
        ArgumentNullException.ThrowIfNull(directory);
        if (OperatingSystem.IsWindows() || !directory.StartsWith('/') || !AttoDeployEndpointV1.Private(directory))
            throw new InvalidOperationException("the store for promoted versions needs an absolute path of a directory that only this user can enter: " + directory);
        try { return new(directory, File.OpenHandle(Path.Combine(directory, "+lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)); }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException)
        {
            throw new InvalidOperationException("another process uses the store for promoted versions: " + directory, failure);
        }
    }

    public void Dispose() => _lock.Dispose();

    internal string ImagePath(string sha256) => Path.Combine(_directory, sha256 + Image);

    /// <summary>Null if there is none.</summary>
    /// <exception cref="InvalidDataException">It is damaged or cannot be read.</exception>
    internal async Task<Promoted?> ReadAsync(string cohort)
    {
        string path = Path.Combine(_directory, cohort + Record), text;
        if (AttoDeployEndpointV1.FileOf(path) is not { } found) return null;
        var damaged = new InvalidDataException("the record of its stored version is damaged");
        if (found.Kind != AttoDeployEndpointV1.FileKind.Regular) throw damaged;
        try
        {
            using var file = File.OpenHandle(path, options: FileOptions.Asynchronous);
            var bytes = new byte[MaximumRecord + 1];
            int used = 0;
            for (int count; used < bytes.Length && (count = await RandomAccess.ReadAsync(file, bytes.AsMemory(used), used).ConfigureAwait(false)) != 0;) used += count;
            text = Encoding.Latin1.GetString(bytes, 0, used);
        }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException) { throw new InvalidDataException(damaged.Message, failure); }
        string[] words = text.Split('\n', '\t');
        if (words.Length is not (11 or 13 or 15 or 17) || !AttoDeployEndpointV1.Digest(words[6]) || !Number(words[8], out ulong starts)) throw damaged;
        // The signature may be missing, and so may the operation.
        string signature = words[9] == "signature" ? words[10] : "";
        string[] by = words[(signature.Length == 0 ? 9 : 11)..];
        Promotion? promotion = null;
        if (by.Length == 6 && by[1].Split(':') is [var space, var sequence])
        {
            if (by[2] is not ("promote" or "canary-start") || !Number(space, out ulong first) || !Number(sequence, out ulong second) || second == 0 || !Number(by[3], out ulong epoch)) throw damaged;
            promotion = new(first, second, by[2], epoch);
        }
        // Only the exact bytes that WriteAsync produces are accepted.
        var record = new Promoted(words[2], words[4], words[6], starts, signature, promotion);
        return record.Text == text ? record : throw damaged;
    }

    private static bool Number(string text, out ulong value) => ulong.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out value);

    internal async Task WriteAsync(string cohort, Promoted record)
    {
        string incoming = Path.Combine(_directory, "+record");
        using (SafeFileHandle file = Create(incoming))
            await RandomAccess.WriteAsync(file, Encoding.Latin1.GetBytes(record.Text), 0).ConfigureAwait(false);
        Publish(incoming, cohort + Record);
    }

    /// <summary>Copies exactly the bytes that have this SHA-256, and returns the path of the copy.</summary>
    /// <exception cref="InvalidDataException">The file cannot be read or has another digest. Any other exception means that the store cannot be written.</exception>
    internal async Task<string> KeepAsync(string path, string sha256)
    {
        // A pipe would make the open wait for its writer.
        if (AttoDeployEndpointV1.FileOf(path, follow: true) is not (AttoDeployEndpointV1.FileKind.Regular, _, _)) throw new InvalidDataException("E_UPGRADE_IMAGE: there is no such file");
        string incoming = Path.Combine(_directory, "+image");
        using (SafeFileHandle from = Readable(() => File.OpenHandle(path, options: FileOptions.Asynchronous)))
        using (SafeFileHandle to = Create(incoming))
        using (var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
        {
            long length = Readable(() => RandomAccess.GetLength(from));
            if (length is < 1 or > MaximumImage) throw new InvalidDataException("E_UPGRADE_IMAGE: the file is empty or too large");
            var bytes = new byte[(int)Math.Min(Chunk, length)];
            for (long at = 0; at < length;)
            {
                int count;
                try { count = await RandomAccess.ReadAsync(from, bytes.AsMemory(0, (int)Math.Min(bytes.Length, length - at)), at).ConfigureAwait(false); }
                catch (IOException failure) { throw new InvalidDataException("E_UPGRADE_IMAGE: " + failure.Message, failure); }
                if (count == 0) throw new InvalidDataException("E_UPGRADE_IMAGE: the file became shorter while it was read");
                hash.AppendData(bytes, 0, count);
                await RandomAccess.WriteAsync(to, bytes.AsMemory(0, count), at).ConfigureAwait(false);
                at += count;
            }
            if (Convert.ToHexStringLower(hash.GetHashAndReset()) != sha256) throw new InvalidDataException("E_UPGRADE_IMAGE: the file has another SHA-256");
        }
        Publish(incoming, sha256 + Image);
        return ImagePath(sha256);
    }

    private static T Readable<T>(Func<T> open)
    {
        try { return open(); }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException) { throw new InvalidDataException("E_UPGRADE_IMAGE: " + failure.Message, failure); }
    }

    /// <summary>Removes the records of other builds, whatever their cohort. An ordinary release replaces what was deployed to the one before it.</summary>
    internal async Task ForgetOtherBuildsAsync(string build)
    {
        foreach (string cohort in Names(Record))
            try { if (await ReadAsync(cohort).ConfigureAwait(false) is { } record && record.Build != build) File.Delete(Path.Combine(_directory, cohort + Record)); }
            catch (InvalidDataException) { }
        Flush();
    }

    /// <summary>Removes each image that no record names and the process does not use.</summary>
    internal async Task SweepAsync(IReadOnlySet<string> used)
    {
        string[] unused = [.. Names(Image).Where(name => AttoDeployEndpointV1.Digest(name) && !used.Contains(name))];
        if (unused.Length == 0) return;
        var recorded = new HashSet<string>(StringComparer.Ordinal);
        foreach (string cohort in Names(Record))
            try { if (await ReadAsync(cohort).ConfigureAwait(false) is { } record) recorded.Add(record.Sha256); }
            catch (InvalidDataException) { return; } // it might name any of them
        foreach (string name in unused) if (!recorded.Contains(name)) File.Delete(ImagePath(name));
    }

    /// <summary>The name to read and write the record of a version that is being tried.</summary>
    internal static string TriedName(string cohort, string sha256) => cohort + "+" + sha256;

    /// <summary>The images that the cohort was trying, by their records.</summary>
    internal string[] Tried(string cohort) =>
        [.. Names(Record).Where(name => name.StartsWith(cohort + "+", StringComparison.Ordinal)).Select(name => name[(cohort.Length + 1)..]).Where(AttoDeployEndpointV1.Digest).Order(StringComparer.Ordinal)];

    /// <summary>Removes a record. It is gone for good before its image may go.</summary>
    internal void Forget(string name)
    {
        File.Delete(Path.Combine(_directory, name + Record));
        Flush();
    }

    private string[] Names(string extension) => [.. Directory.GetFiles(_directory, "*" + extension).Select(path => Path.GetFileName(path)[..^extension.Length])];

    private static SafeFileHandle Create(string path) =>
        File.OpenHandle(path, FileMode.Create, FileAccess.Write, FileShare.None, FileOptions.Asynchronous | FileOptions.WriteThrough);

    private void Publish(string incoming, string name)
    {
        File.Move(incoming, Path.Combine(_directory, name), overwrite: true);
        Flush();
    }

    /// <summary>Makes the new names last. .NET cannot open a directory, so this uses the functions that it is built on.</summary>
    private void Flush()
    {
        nint descriptor = OpenFile(_directory, 0x10 /* read only, close on exec */, 0);
        if (descriptor < 0) throw new IOException("cannot open " + _directory);
        using var directory = new SafeFileHandle(descriptor, ownsHandle: true);
        if (FSync(directory) != 0) throw new IOException("cannot flush " + _directory);
    }

    [LibraryImport("libSystem.Native", EntryPoint = "SystemNative_Open", StringMarshalling = StringMarshalling.Utf8, SetLastError = true)]
    private static partial nint OpenFile(string path, int flags, int mode);
    [LibraryImport("libSystem.Native", EntryPoint = "SystemNative_FSync", SetLastError = true)]
    private static partial int FSync(SafeHandle file);
}

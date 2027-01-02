using System.Globalization;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// The control endpoint for <c>atto-deploy</c> (one process, one host): a Unix
/// socket that speaks atto-deploy-control/1, as atto-source.llvm documents it
/// in docs/ATTO_DEPLOY_CONTROL_V1.md. It adds no deployment rules.
///
/// <para>It runs on the carriers of the runtime and its reactor, and has no
/// thread of its own. Connections are served one after the other; one that
/// stalls is closed after <see cref="IoMilliseconds"/>.</para>
///
/// <para>Authority: the directory of the socket must be private to this user,
/// and the connecting process must run as the same user. Whoever can run
/// programs as that user can deploy, unless <see cref="TrustAsync"/> limits the
/// images. Not a remote or multi-tenant API.</para>
/// </summary>
public sealed partial class AttoDeployEndpointV1 : IAsyncDisposable
{
    public const int MaximumTargets = 64, MaximumRequest = 4096, IoMilliseconds = 2000, TickMilliseconds = 50;
    /// <summary>After this many starts without a good one, a stored version is not used.</summary>
    public const int MaximumStarts = 3;
    private const string Protocol = "atto-deploy-control/1";
    private const int MaximumFields = 11, ReceiptCapacity = 32, WriteChunk = 16 * 1024;
    private static readonly UTF8Encoding Utf8 = new(false, throwOnInvalidBytes: true);

    private readonly Socket _listener;
    private readonly SafeFileHandle? _alive;
    private readonly Action<string>? _report;
    private readonly SocketReadinessReactor _reactor;
    private readonly HostContinuationScheduler _scheduler;
    private readonly CancellationTokenSource _stop = new();
    // Requests and ticks run on different carriers, one at a time.
    private readonly object _work = new();
    private readonly List<Entry> _entries = [];
    private Task _serving = Task.CompletedTask, _ticking = Task.CompletedTask, _confirming = Task.CompletedTask;
    private bool _ticks;
    private AttoDeployTrustV1? _trust; // null: images need no signature
    private AttoDeployStoreV1? _store;
    private string _build = "";
    private int _confirmMilliseconds;
    private readonly SemaphoreSlim _storing = new(1, 1);
    private bool _storeChanged; // a version was promoted, or an image is not used any more
    private string? _staging; // its copy is stored, but no target has it yet

    /// <param name="Signature">Empty if nobody had to sign it.</param>
    private sealed record Version(string Sha256, string Signature);

    private sealed class Entry(string name, string type, IAttoDeployTargetV1 target)
    {
        internal string Name { get; } = name;
        internal string Type { get; } = type;
        internal IAttoDeployTargetV1 Target { get; } = target;
        internal Dictionary<object, Version> Images { get; } = new(ReferenceEqualityComparer.Instance);
        // Another process or an earlier run never has this number.
        internal ulong Namespace { get; } = BitConverter.ToUInt64(RandomNumberGenerator.GetBytes(sizeof(ulong))) | 1;
        internal long Issued, High;
        internal string? Fault, StoreFault; // what its last failed tick or write said
        // Only for a target that can start on a stored version.
        internal object? Stable;
        internal bool Unsaved; // it was promoted and is not recorded yet
        internal string? Saved; // what the record names
        internal AttoDeployStoreV1.Promotion? By; // what promoted the stable version, or the recorded one
        internal AttoDeployStoreV1.Promotion? Promoting; // what will have promoted the candidate
        internal bool Damaged;
        internal ulong Starts;
        internal bool Restarts => Target is IAttoRestartDeployTargetV1;
        /// <summary>Images with a record that they are being tried. Only used in the turn of <c>_storing</c>.</summary>
        internal HashSet<string> Tried { get; } = new(StringComparer.Ordinal);
        internal bool OutlivesProcess => Target is IAttoRestartDeployTargetV1 { StateOutlivesProcess: true };
        internal Receipt?[] Receipts { get; } = new Receipt?[ReceiptCapacity];
    }

    private sealed record Receipt(long Sequence, string Request, string Kind, AttoDeployOutcomeV1 Outcome, AttoDeployStateV1 After);

    private AttoDeployEndpointV1(Socket listener, SafeFileHandle? alive, SocketReadinessReactor reactor, HostContinuationScheduler scheduler, Action<string>? report)
    { _report = report; _listener = listener; _alive = alive; _reactor = reactor; _scheduler = scheduler; }

    /// <summary>Creates the socket, and replaces one that a dead process left.</summary>
    /// <exception cref="InvalidOperationException">The path cannot be used.</exception>
    public static async Task<AttoDeployEndpointV1> OpenAsync(string path, SocketReadinessReactor reactor, HostContinuationScheduler scheduler,
        Action<string>? report = null)
    {
        ArgumentNullException.ThrowIfNull(path);
        ArgumentNullException.ThrowIfNull(reactor);
        ArgumentNullException.ThrowIfNull(scheduler);
        InvalidOperationException Unusable(Exception? inner = null) => new(
            "the actor control socket needs an unused absolute path in a directory that only this user can enter: " + path, inner);
        Socket? listener = null;
        SafeFileHandle? alive = null;
        try
        {
            if (OperatingSystem.IsWindows() || !path.StartsWith('/') || Path.GetDirectoryName(path) is not { } directory) throw Unusable();
            uint user = UserId();
            if (!Private(directory, user, follow: true)) throw Unusable();
            var address = new UnixDomainSocketEndPoint(path);
            // A live socket refuses connections too while many are waiting, so that
            // alone does not prove its process dead. This lock ends with its process.
            // The file stays, because another process may be about to lock it.
            alive = File.OpenHandle(path + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            if (FileOf(path) is { } existing)
            {
                if (existing.Kind != FileKind.Socket || existing.Owner != user || !await DeadAsync(address).ConfigureAwait(false)) throw Unusable();
                File.Delete(path);
            }
            listener = Listen(address);
            return new AttoDeployEndpointV1(listener, alive, reactor, scheduler, report);
        }
        catch (Exception failure)
        {
            listener?.Dispose();
            alive?.Dispose();
            if (failure is SocketException or ArgumentException or IOException or UnauthorizedAccessException) throw Unusable(failure);
            throw;
        }
    }

    private static Socket Listen(UnixDomainSocketEndPoint address)
    {
        var listener = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified) { Blocking = false };
        try
        {
            listener.Bind(address);
            listener.Listen(8);
            return listener;
        }
        catch { listener.Dispose(); throw; }
    }

    /// <summary>Creates a socket that <c>atto-deploy --service NAME</c> finds
    /// next to those of the other processes of the service:
    /// <c>DIR/NAME/PID.sock</c>. DIR is <c>$ATTO_DEPLOY_DIR</c>, or
    /// <c>/tmp/atto-deploy-UID</c>.</summary>
    /// <param name="service">1 to 48 of a to z, 0 to 9, dots, dashes and
    /// underscores, and a letter or digit first.</param>
    /// <exception cref="InvalidOperationException">The name or the directory cannot be used.</exception>
    public static async Task<AttoDeployEndpointV1> OpenServiceAsync(string service, SocketReadinessReactor reactor, HostContinuationScheduler scheduler,
        Action<string>? report = null)
    {
        ArgumentNullException.ThrowIfNull(service);
        ArgumentNullException.ThrowIfNull(reactor);
        ArgumentNullException.ThrowIfNull(scheduler);
        if (service.Length is 0 or > 48 || !char.IsAsciiLetterOrDigit(service[0]) ||
            !service.All(letter => char.IsAsciiLetterLower(letter) || char.IsAsciiDigit(letter) || "._-".Contains(letter)))
            throw new InvalidOperationException("a service name has 1 to 48 of a to z, 0 to 9, '.', '_' and '-', and starts with a letter or digit: " + OneLine(service));
        string? chosen = Environment.GetEnvironmentVariable("ATTO_DEPLOY_DIR");
        if (chosen is "") chosen = null;
        InvalidOperationException Unusable(Exception? inner = null) => new("the actor control socket of service " + service +
            " needs a directory that only this user can enter: $ATTO_DEPLOY_DIR, or /tmp/atto-deploy-UID" + (inner is null ? "" : " (" + inner.Message + ")"), inner);
        if (OperatingSystem.IsWindows()) throw Unusable();
        try
        {
            uint user = UserId();
            string parent = chosen ?? "/tmp/atto-deploy-" + user.ToString(CultureInfo.InvariantCulture), directory = Path.Combine(parent, service);
            // Only a path that the user chose may lead through a symbolic link.
            if (!parent.StartsWith('/') || !MakePrivate(parent, user, follow: chosen is not null) || !MakePrivate(directory, user, follow: false)) throw Unusable();
            // Without this lock another process could remove a socket that is bound but not listening yet.
            using SafeFileHandle turn = await LockAsync(Path.Combine(directory, ".lock")).ConfigureAwait(false) ?? throw Unusable();
            foreach (string path in Directory.GetFiles(directory, "*.sock"))
                // Outside Linux a busy process refuses connections too, so there it must be gone.
                if ((OperatingSystem.IsLinux() || Ended(Path.GetFileName(path))) && FileOf(path) is (FileKind.Socket, var owner, _) && owner == user &&
                    await DeadAsync(new UnixDomainSocketEndPoint(path)).ConfigureAwait(false)) File.Delete(path);
            // Containers that share the directory can have equal process IDs.
            string name = Path.Combine(directory, Environment.ProcessId.ToString(CultureInfo.InvariantCulture));
            for (int at = 0; at < 100; at++)
            {
                string path = name + (at == 0 ? "" : "-" + at.ToString(CultureInfo.InvariantCulture)) + ".sock";
                if (FileOf(path) is null) return new AttoDeployEndpointV1(Listen(new UnixDomainSocketEndPoint(path)), null, reactor, scheduler, report);
            }
            throw Unusable();
        }
        catch (Exception failure) when (failure is SocketException or ArgumentException or IOException or UnauthorizedAccessException) { throw Unusable(failure); }
    }

    internal static bool Private(string directory) => Private(directory, UserId(), follow: true);
    private static bool Private(string directory, uint user, bool follow) =>
        FileOf(directory, follow) is (FileKind.Directory, var owner, var access) && owner == user && (access & 0x3F) == 0;

    [System.Runtime.Versioning.UnsupportedOSPlatform("windows")]
    private static bool MakePrivate(string directory, uint user, bool follow)
    {
        if (FileOf(directory, follow) is null)
            Directory.CreateDirectory(directory, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        return Private(directory, user, follow);
    }

    /// <summary>The same <c>flock</c> that native programs use. Null if others hold it for too long.</summary>
    private static async Task<SafeFileHandle?> LockAsync(string path)
    {
        for (long deadline = Environment.TickCount64 + IoMilliseconds; ; await Task.Delay(5).ConfigureAwait(false))
            try { return File.OpenHandle(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
            catch (IOException) when (Environment.TickCount64 < deadline) { }
            catch (IOException) { return null; }
    }

    /// <summary>Whether the process that this socket is named after is gone.</summary>
    private static bool Ended(string name)
    {
        string digits = string.Concat(name.TakeWhile(char.IsAsciiDigit));
        if (!int.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out int id) || id == 0) return false;
        try { using var process = System.Diagnostics.Process.GetProcessById(id); return false; }
        catch (ArgumentException) { return true; }
    }

    private static async Task<bool> DeadAsync(UnixDomainSocketEndPoint address)
    {
        using var probe = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        using var limit = new CancellationTokenSource(IoMilliseconds);
        try { await probe.ConnectAsync(address, limit.Token).ConfigureAwait(false); return false; }
        catch (SocketException failure) { return failure.SocketErrorCode == SocketError.ConnectionRefused; }
        catch (OperationCanceledException) { return false; }
    }

    /// <summary>Offers a target under a name. Call it before <see cref="Start"/>.
    /// False: the name is taken or cannot be used, or there are too many.</summary>
    /// <param name="name">1 to 63 letters, digits, dots, dashes or underscores.</param>
    public bool TryAdd(string name, string actorType, IAttoDeployTargetV1 target)
    {
        ArgumentNullException.ThrowIfNull(target);
        if (!Plain(name, 63, "._-") || !Plain(actorType, 127, "._") || _entries.Count == MaximumTargets ||
            _entries.Any(known => known.Name == name)) return false;
        _entries.Add(new Entry(name, actorType, target));
        return true;
    }

    private static bool Plain(string text, int most, string extra) => text.Length >= 1 && text.Length <= most &&
        text.All(letter => char.IsAsciiLetterOrDigit(letter) || extra.Contains(letter));

    /// <summary>From now on <c>stage</c> needs a signature by one of the keys in
    /// this file, and so does a stored version at the next start: see "Signed
    /// images" in atto-common-source contracts/v1/hot-deploy/README.md. Call it
    /// before <see cref="RestoreAsync"/> and <see cref="Start"/>.</summary>
    /// <param name="path">A file with 1 to 16 lines <c>p256 KEY NAME</c>.</param>
    /// <exception cref="InvalidOperationException">The file cannot be used. The program must not go on without the check.</exception>
    public async Task TrustAsync(string path)
    {
        ArgumentNullException.ThrowIfNull(path);
        if (_trust is not null || _store is not null || !_serving.IsCompleted) throw new InvalidOperationException("the trusted deploy keys must be given once, before anything else starts");
        _trust = await AttoDeployTrustV1.ReadAsync(path).ConfigureAwait(false);
    }

    /// <summary>Whether this process may run the image: every image while no keys are trusted.</summary>
    private bool Allowed(Entry entry, string sha256, string signature) => _trust is null || _trust.Signed(entry.Name, sha256, signature);

    /// <summary>Keeps promoted versions in a directory, and starts the targets on
    /// those that an earlier process of the same build promoted. Call it after the
    /// last <see cref="TryAdd"/> and before <see cref="Start"/>. A version that
    /// cannot be used is reported, and its target starts as it was built.</summary>
    /// <param name="directory">An absolute path that only this user can enter. One process uses it at a time.</param>
    /// <param name="build">Identifies the program without what was deployed to it: up to 127 letters, digits, dots, dashes and underscores.</param>
    /// <param name="confirmMilliseconds">A start is a good one after this time, or when <see cref="ConfirmStartAsync"/> says so.</param>
    /// <exception cref="InvalidOperationException">The directory cannot be used.</exception>
    public async Task RestoreAsync(string directory, string build, int confirmMilliseconds)
    {
        ArgumentNullException.ThrowIfNull(build);
        ArgumentOutOfRangeException.ThrowIfLessThan(confirmMilliseconds, 1);
        if (!Plain(build, 127, "._-")) throw new ArgumentException("not a name for a build", nameof(build));
        if (_store is not null) throw new InvalidOperationException("there is a store already");
        AttoDeployStoreV1 store = _store = AttoDeployStoreV1.Open(directory);
        (_build, _confirmMilliseconds) = (build, confirmMilliseconds);
        try { await store.ForgetOtherBuildsAsync(build).ConfigureAwait(false); }
        catch (Exception failure) when (Unwritable(failure)) { throw new InvalidOperationException("the store for promoted versions cannot be written: " + directory, failure); }
        foreach (Entry entry in _entries)
        {
            if (entry.Target is not IAttoRestartDeployTargetV1 target) continue;
            try
            {
                if (await store.ReadAsync(entry.Name).ConfigureAwait(false) is not { } record) continue;
                if (!Allowed(entry, record.Sha256, record.Signature))
                {
                    _report?.Invoke($"actor {entry.Name} starts on the program's own version: no trusted key signed the stored one");
                    continue;
                }
                (entry.Saved, entry.Starts, entry.By) = (record.Sha256, record.Starts, record.By);
                if (record.Starts >= MaximumStarts) throw new InvalidDataException($"none of its last {MaximumStarts} starts with the stored version was a good one");
                if (record.Type != entry.Type) throw new InvalidDataException("the stored version is one of " + record.Type);
                // Counted before any code of the image runs.
                record = record with { Starts = ++entry.Starts };
                await store.WriteAsync(entry.Name, record).ConfigureAwait(false);
                object image = await target.LoadAsync(store.ImagePath(record.Sha256), record.Sha256).ConfigureAwait(false);
                entry.Images.Add(image, new(record.Sha256, record.Signature));
                if (!target.TryBegin(image)) throw new InvalidDataException("the stored version does not fit this program");
                entry.Stable = image;
            }
            catch (Exception failure)
            {
                entry.Damaged = entry.Saved is null;
                _report?.Invoke($"actor {entry.Name} starts on the program's own version: {OneLine(failure.Message)}");
            }
        }
        // After the stable versions are known: those that were being tried when a process ended.
        foreach (Entry entry in _entries)
        {
            if (entry.Target is not IAttoRestartDeployTargetV1 { StateOutlivesProcess: true } target) continue;
            foreach (string sha256 in store.Tried(entry.Name))
                try { await TakeBackAsync(store, entry, target, sha256).ConfigureAwait(false); }
                catch (Exception failure)
                {
                    // The record stays, so staging the same version again still helps.
                    _report?.Invoke($"what actor {entry.Name} saved on version {sha256}, which was being tried, cannot be taken back: {OneLine(failure.Message)}");
                }
        }
        _storeChanged = true; // images that a crash left
        await StoreAsync().ConfigureAwait(false);
    }

    private async Task TakeBackAsync(AttoDeployStoreV1 store, Entry entry, IAttoRestartDeployTargetV1 target, string sha256)
    {
        string name = AttoDeployStoreV1.TriedName(entry.Name, sha256);
        // A process may have ended between the record of its promotion and the end of this one.
        if (sha256 == entry.Saved) { store.Forget(name); return; }
        if (await store.ReadAsync(name).ConfigureAwait(false) is not { } record) return;
        if (record.Sha256 != sha256) throw new InvalidDataException("its record names another image");
        if (!Allowed(entry, sha256, record.Signature)) throw new InvalidDataException("no trusted key signed it");
        if (record.Starts >= MaximumStarts) throw new InvalidDataException($"none of the last {MaximumStarts} starts with it was a good one");
        if (record.Type != entry.Type) throw new InvalidDataException("it is one of " + record.Type);
        // Counted before any code of the image runs.
        await store.WriteAsync(name, record with { Starts = record.Starts + 1 }).ConfigureAwait(false);
        object image = await target.LoadAsync(store.ImagePath(sha256), sha256).ConfigureAwait(false);
        entry.Images.Add(image, new(sha256, record.Signature));
        if (!target.TryTakeBack(image)) throw new InvalidDataException("the version that runs now cannot go on from it");
        entry.Tried.Add(sha256);
    }

    /// <summary>The program runs well, so the next process may start on the same versions.</summary>
    public async Task ConfirmStartAsync()
    {
        if (_store is not { } store) return;
        await _storing.WaitAsync().ConfigureAwait(false);
        try
        {
            foreach (Entry entry in _entries)
            {
                await ConfirmTriedAsync(store, entry).ConfigureAwait(false);
                Version stable;
                AttoDeployStoreV1.Promotion? by;
                lock (_work)
                {
                    if (entry.Starts == 0 || entry.Stable is null) continue;
                    stable = entry.Images[entry.Stable];
                    if (stable.Sha256 != entry.Saved) continue;
                    by = entry.By;
                }
                await SaveAsync(store, entry, stable, by).ConfigureAwait(false);
            }
        }
        finally { _storing.Release(); }
    }

    private async Task ConfirmTriedAsync(AttoDeployStoreV1 store, Entry entry)
    {
        foreach (string sha256 in entry.Tried)
        {
            Version? version;
            lock (_work) version = entry.Images.Values.FirstOrDefault(known => known.Sha256 == sha256);
            if (version is null) continue; // its record goes with the next sweep
            try { await WriteTriedAsync(store, entry, version).ConfigureAwait(false); }
            catch (Exception failure) when (Unwritable(failure)) { } // one start less is left
        }
    }

    private Task WriteTriedAsync(AttoDeployStoreV1 store, Entry entry, Version version) =>
        store.WriteAsync(AttoDeployStoreV1.TriedName(entry.Name, version.Sha256), new(_build, entry.Type, version.Sha256, 0, version.Signature, By: null));

    /// <summary>Ends the records of versions that have left, or that are the recorded stable one now.</summary>
    private void ForgetTried(AttoDeployStoreV1 store, Entry entry)
    {
        string[] over;
        lock (_work)
            over = [.. entry.Tried.Where(sha256 => entry.Images.Values.All(known => known.Sha256 != sha256)
                || (!entry.Unsaved && entry.Saved == sha256 && entry.Stable is { } stable && entry.Images[stable].Sha256 == sha256))];
        foreach (string sha256 in over)
        {
            store.Forget(AttoDeployStoreV1.TriedName(entry.Name, sha256));
            entry.Tried.Remove(sha256);
        }
    }

    private async Task ConfirmLaterAsync()
    {
        await PauseAsync(_confirmMilliseconds);
        if (!_stop.IsCancellationRequested) await ConfirmStartAsync();
    }

    /// <summary>Records what was promoted, and removes the copies that nobody needs.
    /// What could not be recorded is tried again at every request.</summary>
    private async Task StoreAsync()
    {
        if (_store is not { } store) return;
        await _storing.WaitAsync().ConfigureAwait(false);
        try
        {
            bool sweep;
            lock (_work) (sweep, _storeChanged) = (_storeChanged, false);
            foreach (Entry entry in _entries)
            {
                Version promoted;
                AttoDeployStoreV1.Promotion? by;
                lock (_work)
                {
                    if (!entry.Unsaved) continue;
                    (promoted, by) = (entry.Images[entry.Stable!], entry.By);
                }
                sweep |= await SaveAsync(store, entry, promoted, by).ConfigureAwait(false);
            }
            if (!sweep) return;
            HashSet<string> used;
            lock (_work) used = [.. _entries.SelectMany(entry => entry.Images.Values).Select(version => version.Sha256), .. _staging is { } staging ? new[] { staging } : []];
            try { foreach (Entry entry in _entries) ForgetTried(store, entry);
                  await store.SweepAsync(used).ConfigureAwait(false); }
            catch (Exception failure) when (Unwritable(failure)) { } // the next one removes them
        }
        finally { _storing.Release(); }
    }

    private async Task<bool> SaveAsync(AttoDeployStoreV1 store, Entry entry, Version version, AttoDeployStoreV1.Promotion? by)
    {
        try { await store.WriteAsync(entry.Name, new(_build, entry.Type, version.Sha256, 0, version.Signature, by)).ConfigureAwait(false); }
        catch (Exception failure) when (Unwritable(failure))
        {
            if (entry.StoreFault != failure.Message) _report?.Invoke($"the promoted version of {entry.Name} could not be stored: {OneLine(entry.StoreFault = failure.Message)}");
            return false;
        }
        lock (_work)
        {
            (entry.Saved, entry.Starts, entry.Damaged, entry.StoreFault) = (version.Sha256, 0, false, null);
            // Another one may have been promoted meanwhile.
            if (entry.Images[entry.Stable!].Sha256 == version.Sha256 && entry.By == by) entry.Unsaved = false;
        }
        return true;
    }

    private static bool Unwritable(Exception failure) => failure is IOException or UnauthorizedAccessException;

    public void Start()
    {
        _serving = _scheduler.Run(ServeAsync);
        lock (_work)
            if (_entries.Any(entry => entry.Images.Count != 0)) // old code may have to leave, without waiting for a request
            {
                _ticks = true;
                _ticking = _scheduler.Run(TickLaterAsync);
            }
        if (_store is not null) _confirming = _scheduler.Run(ConfirmLaterAsync);
    }

    /// <summary>Stops serving and removes the socket. Running canaries stop where they are.</summary>
    public async ValueTask DisposeAsync()
    {
        _stop.Cancel();
        try
        {
            await _serving.ConfigureAwait(false);
            Task ticking;
            lock (_work) ticking = _ticking;
            await ticking.ConfigureAwait(false);
            await _confirming.ConfigureAwait(false);
            await StoreAsync().ConfigureAwait(false);
        }
        finally
        {
            _listener.Dispose(); // also removes its file
            _alive?.Dispose();
            _store?.Dispose();
            _storing.Dispose();
            _stop.Dispose();
        }
    }

    // ---- Connections ----

    private async Task ServeAsync()
    {
        while (!_stop.IsCancellationRequested)
        {
            Socket? client = null;
            var (state, _) = await WaitAsync(publish => _reactor.TryAccept(_listener, Timeout.InfiniteTimeSpan,
                (outcome, accepted) => { client = accepted; publish(outcome, 0); }));
            if (client is null)
            {
                // The reactor is full or the client has already gone.
                if (state != SocketReadiness.Retry) await PauseAsync(TickMilliseconds);
                continue;
            }
            using (client)
                try { if (SameUser(client)) await ServeAsync(client); }
                catch (Exception) { } // this client gets no complete answer; the next one is served
        }
    }

    private async Task ServeAsync(Socket client)
    {
        if (await ReadRequestAsync(client) is not { } request) return;
        await StoreAsync(); // a canary may have promoted its version since
        byte[] reply = Utf8.GetBytes(await AnswerAsync(request.Split('\t')) + "end\n"); // without this line it was cut short
        long deadline = Environment.TickCount64 + IoMilliseconds;
        for (int sent = 0; sent < reply.Length;)
        {
            ReadOnlyMemory<byte> rest = reply.AsMemory(sent, Math.Min(WriteChunk, reply.Length - sent));
            var (state, count) = await WaitAsync(publish => _reactor.TryWrite(client, rest, Left(deadline), publish));
            if (state is not (SocketReadiness.Ready or SocketReadiness.Retry)) return; // the controller can look the receipt up
            sent += count;
        }
    }

    /// <summary>One line, or null if this client gets no answer.</summary>
    private async Task<string?> ReadRequestAsync(Socket client)
    {
        var line = new byte[MaximumRequest];
        long deadline = Environment.TickCount64 + IoMilliseconds;
        for (int used = 0; used < line.Length;)
        {
            Memory<byte> rest = line.AsMemory(used);
            var (state, count) = await WaitAsync(publish => _reactor.TryRead(client, rest, Left(deadline), publish));
            if (state == SocketReadiness.Retry && Environment.TickCount64 < deadline) continue;
            if (state != SocketReadiness.Ready || count == 0) return null;
            used += count;
            int end = Array.IndexOf(line, (byte)'\n', 0, used);
            if (end < 0) continue;
            // Exactly one request, and no NUL that would hide part of it.
            if (end != used - 1 || Array.IndexOf(line, (byte)0, 0, used) >= 0) return null;
            try { return Utf8.GetString(line, 0, end); }
            catch (ArgumentException) { return null; }
        }
        return null;
    }

    private static TimeSpan Left(long deadline) => TimeSpan.FromMilliseconds(Math.Max(0, deadline - Environment.TickCount64));

    private async Task<(SocketReadiness State, int Count)> WaitAsync(Func<Action<SocketReadiness, int>, SocketReadinessReactor.Watch?> begin)
    {
        var completion = new TaskCompletionSource<(SocketReadiness, int)>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (_stop.IsCancellationRequested) return (SocketReadiness.Cancelled, 0);
        if (begin((state, count) => completion.TrySetResult((state, count))) is not { } watch) return (SocketReadiness.Failed, 0);
        using var registration = _stop.Token.Register(() => _reactor.Cancel(watch));
        return await completion.Task;
    }

    private async Task PauseAsync(int milliseconds)
    {
        var (state, _) = await WaitAsync(publish => _reactor.TryTimer(TimeSpan.FromMilliseconds(milliseconds), outcome => publish(outcome, 0)));
        if (state == SocketReadiness.Failed && !_stop.IsCancellationRequested) // the reactor has no room for a timer
            try { await Task.Delay(milliseconds, _stop.Token); }
            catch (OperationCanceledException) { }
    }

    // ---- Work between requests ----

    private async Task TickLaterAsync()
    {
        while (true)
        {
            await PauseAsync(TickMilliseconds);
            await StoreAsync();
            lock (_work)
                if (_stop.IsCancellationRequested || !TickLocked()) { _ticks = false; return; }
        }
    }

    private void AfterRequestLocked()
    {
        if (!TickLocked() || _ticks) return;
        _ticks = true;
        _ticking = _scheduler.Run(TickLaterAsync);
    }

    /// <summary>True while a target or the store has more to do, or an old image is still in use.</summary>
    private bool TickLocked()
    {
        bool more = false;
        foreach (Entry entry in _entries)
            try { more |= Tick(entry); }
            catch (Exception failure)
            {
                // The other targets go on, and this one is asked again.
                more = true;
                if (entry.Fault != failure.Message) _report?.Invoke($"the rollout of {entry.Name} failed: {OneLine(entry.Fault = failure.Message)}");
            }
        return more || _storeChanged;
    }

    private bool Tick(Entry entry)
    {
        bool more = entry.Target.Tick(Environment.TickCount64);
        if (entry.Images.Count == 0) return more;
        AttoDeployStateV1 state = entry.Target.State();
        if (_store is not null && entry.Restarts && !ReferenceEquals(state.Stable, entry.Stable))
        {
            entry.Stable = state.Stable;
            (entry.By, entry.Promoting) = (entry.Promoting, null);
            entry.Unsaved = _storeChanged = true;
        }
        foreach (object image in entry.Images.Keys.ToArray())
        {
            if (ReferenceEquals(image, state.Stable) || ReferenceEquals(image, state.Candidate)) continue;
            if (!entry.Target.Retire(image)) { more = true; continue; }
            entry.Images.Remove(image);
            _storeChanged |= _store is not null;
        }
        return more;
    }

    // ---- Requests ----

    private static string Head(int status) => $"{Protocol}\t{status}\t{StatusName(status)}\n";
    private static string Nothing(int status, string? error = null) =>
        Head(status) + "ran\t0\n" + (error is null ? "" : "error\t" + OneLine(error) + "\n");
    private static string OneLine(string text) => string.Concat(text.Select(letter => char.IsControl(letter) ? ' ' : letter));

    private async Task<string> AnswerAsync(string[] fields)
    {
        string malformed = Nothing(AttoDeployRouteV1.InvalidArgument, "malformed request");
        if (fields.Length is < 2 or > MaximumFields || fields[0] != Protocol) return malformed;
        string verb = fields[1];
        if (verb == "inspect" && fields.Length == 2) lock (_work) { AfterRequestLocked(); return InspectLocked(); }
        if (fields.Length < 3) return malformed;
        if (_entries.Find(known => known.Name == fields[2]) is not { } entry) return Nothing(AttoDeployRouteV1.InvalidArgument, "unknown cohort");
        if (verb == "issue" && fields.Length == 3)
            lock (_work)
            {
                long next = AttoDeployReceiptV1.Issue(entry.Issued);
                if (next == 0) return Head(AttoDeployRouteV1.ResourceLimit);
                entry.Issued = next;
                return Head(AttoDeployRouteV1.Ok) + $"operation\t{entry.Namespace}:{next}\n";
            }
        if (fields.Length < 5 || !Number(fields[3], out ulong space) || !Number(fields[4], out ulong wide) || wide == 0) return malformed;
        bool own = space == entry.Namespace;
        long sequence = (long)Math.Min(wide, long.MaxValue);
        if (!own) lock (_work) if (entry.By is { } by && (by.Namespace, by.Sequence) == (space, wide)) return Recall(entry, by, fields);
        if (verb == "receipt" && fields.Length == 5)
            lock (_work)
                return Admit(entry, own, sequence, null) switch
                {
                    AttoDeployReceiptV1.Replay => Text(entry, KeptLocked(entry, sequence)!, replayed: true),
                    AttoDeployReceiptV1.Run => Nothing(AttoDeployRouteV1.OutcomeUnknown),
                    var refused => Nothing(Refusal(refused))
                };
        if (verb == "canary-cancel" && fields.Length == 5)
            lock (_work) return SubmitLocked(entry, own, sequence, verb, verb, new AttoDeployChangeV1.CancelCanary(), 0)();
        if (fields.Length < 6 || !Number(fields[5], out ulong number)) return malformed;
        long epoch = (long)Math.Min(number, long.MaxValue);
        // Neither the path nor the signature is part of what identifies a request, as in the native endpoint.
        if (verb == "stage" && fields.Length >= 8 && Digest(fields[6]) && fields[7].StartsWith('/') && StageOptions(fields[8..], out ulong argument, out AttoDeployDrainV1 drain, out string signature))
        {
            // Before the operation ID, so that a refusal does not use it up.
            if (signature.Length != 0 && _trust is null) return Nothing(AttoDeployRouteV1.InvalidArgument, "no keys are trusted here, so the signature cannot be checked");
            if (!Allowed(entry, fields[6], signature))
                return Nothing(AttoDeployRouteV1.InvalidArtifact, signature.Length != 0 ? "no trusted key signed this image for this cohort" : "only signed images are taken here");
            return await StageAsync(entry, own, sequence, epoch, new(fields[6], signature), fields[7], argument, drain);
        }
        AttoDeployChangeV1? change = (verb, fields.Length) switch
        {
            ("traffic", 7) when Number(fields[6], out ulong bps) && bps <= AttoDeployRouteV1.Buckets => new AttoDeployChangeV1.SetTraffic((int)bps),
            ("promote", 6) => new AttoDeployChangeV1.Promote(),
            ("abort", 6) => new AttoDeployChangeV1.Abort(),
            ("canary-continue", 6) => new AttoDeployChangeV1.ContinueCanary(),
            ("canary-start", 8) when Policy(fields[6], fields[7]) is { } policy => new AttoDeployChangeV1.StartCanary(policy),
            _ => null
        };
        if (change is null) return malformed;
        Func<string> answer;
        lock (_work) answer = SubmitLocked(entry, own, sequence, string.Join('\t', fields.Skip(5).Prepend(verb)), verb, change, epoch);
        // The answer says what a restart would run.
        if (verb == "promote") await StoreAsync();
        lock (_work) return answer();
    }

    private async Task<string> StageAsync(Entry entry, bool own, long sequence, long epoch, Version version, string path, ulong argument, AttoDeployDrainV1 drain)
    {
        string sha256 = version.Sha256;
        string request = $"stage\t{epoch}\t{sha256}\t{argument}\t{drain}";
        lock (_work)
        {
            // A request that is known or bound to be refused loads nothing.
            if (Admit(entry, own, sequence, request) != AttoDeployReceiptV1.Run)
                return SubmitLocked(entry, own, sequence, request, "stage", null!, epoch)();
            if (entry.Target.State().Epoch != epoch) return Nothing(AttoDeployRouteV1.StaleEpoch);
        }
        if (_store is { } store && entry.Restarts)
        {
            lock (_work) _staging = sha256;
            try { path = await store.KeepAsync(path, sha256); }
            catch (Exception failure)
            {
                lock (_work) _staging = null;
                return Nothing(failure is InvalidDataException ? AttoDeployRouteV1.InvalidArtifact : AttoDeployRouteV1.ResourceLimit,
                    failure is InvalidDataException ? failure.Message : "the version could not be stored: " + failure.Message);
            }
        }
        object image;
        try { image = await entry.Target.LoadAsync(path, sha256); }
        catch (Exception failure)
        {
            lock (_work) (_staging, _storeChanged) = (null, _store is not null);
            return Nothing(failure is OutOfMemoryException ? AttoDeployRouteV1.ResourceLimit : AttoDeployRouteV1.InvalidArtifact, failure.Message);
        }
        // What this version saves outlives the process, so the next one must know of it before it runs anything.
        if (_store is not { } records || !entry.OutlivesProcess) return Submit();
        await _storing.WaitAsync();
        try
        {
            entry.Tried.Add(sha256); // first: a failed write may leave a record too
            await WriteTriedAsync(records, entry, version);
            return Submit();
        }
        catch (Exception failure) when (Unwritable(failure))
        {
            lock (_work)
            {
                // The target has not seen it, so it only has to be forgotten.
                entry.Images.Add(image, version);
                (_staging, _storeChanged) = (null, true);
                AfterRequestLocked();
            }
            return Nothing(AttoDeployRouteV1.ResourceLimit, "the version could not be recorded: " + failure.Message);
        }
        finally { _storing.Release(); }

        string Submit()
        {
            lock (_work)
            {
                entry.Images.Add(image, version);
                _staging = null;
                return SubmitLocked(entry, own, sequence, request, "stage", new AttoDeployChangeV1.Stage(image, argument, drain), epoch)();
            }
        }
    }

    /// <summary>Returns what makes the answer, under the lock.</summary>
    private Func<string> SubmitLocked(Entry entry, bool own, long sequence, string request, string kind, AttoDeployChangeV1 change, long epoch)
    {
        int admitted = Admit(entry, own, sequence, request);
        if (admitted == AttoDeployReceiptV1.Replay) return () => Text(entry, KeptLocked(entry, sequence)!, replayed: true);
        if (admitted != AttoDeployReceiptV1.Run) return () => Nothing(Refusal(admitted));
        entry.High = sequence; // first: whatever happens now, this ID is used up
        AttoDeployOutcomeV1 outcome;
        try { outcome = entry.Target.Run(change, epoch); }
        catch (Exception failure) { outcome = new(AttoDeployRouteV1.ResourceLimit, Reason: failure.Message); }
        if (outcome.Status == AttoDeployRouteV1.Ok && kind != "canary-continue")
            entry.Promoting = kind is "promote" or "canary-start" ? new(entry.Namespace, (ulong)sequence, kind, (ulong)epoch) : null;
        var receipt = new Receipt(sequence, request, kind, outcome, entry.Target.State());
        // It must not keep a retired image alive.
        receipt = receipt with { After = receipt.After with { Stable = null, Candidate = null } };
        entry.Receipts[AttoDeployReceiptV1.Slot(sequence, ReceiptCapacity)] = receipt;
        AfterRequestLocked();
        return () => Text(entry, receipt, replayed: false);
    }

    /// <summary>The one receipt that outlives its process: that of the promotion in the record.
    /// It is written together with the version, so it is there exactly if the promotion is.</summary>
    private static string Recall(Entry entry, AttoDeployStoreV1.Promotion by, string[] fields)
    {
        bool lookup = fields[1] == "receipt" && fields.Length == 5;
        // The record does not hold the steps of a canary, so one that is sent again cannot be compared.
        if (fields[1] == "canary-start" && by.Kind == "canary-start")
            return Nothing(AttoDeployRouteV1.OutcomeUnknown, "this canary ran before a restart; look its receipt up");
        if (!lookup && !(fields.Length == 6 && fields[1] == by.Kind && Number(fields[5], out ulong epoch) && epoch == by.Epoch)) return Nothing(AttoDeployRouteV1.OperationConflict);
        return Head(AttoDeployRouteV1.Ok) +
            $"ran\t1\nreplayed\t1\nkind\t{by.Kind}\noperation\t{by.Namespace}:{by.Sequence}\nresult\t{StatusName(AttoDeployRouteV1.Ok)}\nbefore_restart\t1\n" +
            $"stable\t{ImageName(entry, entry.Target.State().Stable, "host")}\n{AfterRestart(entry)}";
    }

    /// <param name="request">Null matches any.</param>
    private static int Admit(Entry entry, bool own, long sequence, string? request)
    {
        Receipt? kept = KeptLocked(entry, sequence);
        return AttoDeployReceiptV1.Admit(own, sequence, entry.Issued, entry.High, kept is not null, kept is not null && (request is null || kept.Request == request));
    }

    private static Receipt? KeptLocked(Entry entry, long sequence) =>
        entry.Receipts[AttoDeployReceiptV1.Slot(sequence, ReceiptCapacity)] is { } kept && kept.Sequence == sequence ? kept : null;

    private static int Refusal(int admitted) => admitted switch
    {
        AttoDeployReceiptV1.Conflict => AttoDeployRouteV1.OperationConflict,
        AttoDeployReceiptV1.Expired => AttoDeployRouteV1.ReceiptExpired,
        AttoDeployReceiptV1.Unknown => AttoDeployRouteV1.OutcomeUnknown,
        _ => AttoDeployRouteV1.InvalidArgument
    };

    private static string Text(Entry entry, Receipt receipt, bool replayed)
    {
        var (outcome, after) = (receipt.Outcome, receipt.After);
        string text = Head(outcome.Status) +
            $"ran\t1\nreplayed\t{(replayed ? 1 : 0)}\nkind\t{receipt.Kind}\noperation\t{entry.Namespace}:{receipt.Sequence}\nresult\t{StatusName(outcome.Status)}\n" +
            $"epoch\t{after.Epoch}\ncandidate_bps\t{after.CandidateBps}\nmembers\t{after.StableMembers + after.CandidateMembers}\non_candidate\t{after.CandidateMembers}\n" +
            $"moved_to_candidate\t{outcome.MovedToCandidate}\nmoved_to_stable\t{outcome.MovedToStable}\n";
        if (outcome.Reason is { } reason) text += "reason\t" + OneLine(reason) + "\n";
        return receipt.Kind == "promote" ? text + $"stable\t{ImageName(entry, entry.Target.State().Stable, "host")}\n{AfterRestart(entry)}" : text;
    }

    /// <summary>What the next process would run.</summary>
    private static string AfterRestart(Entry entry) =>
        $"after_restart\t{(entry.Damaged ? "unknown" : entry.Starts < MaximumStarts && entry.Saved is { } saved ? saved : "host")}\n" +
        (entry.Starts == 0 ? "" : $"unconfirmed_starts\t{entry.Starts}\n");

    private static string ImageName(Entry entry, object? image, string none) =>
        image is null ? none : entry.Images.TryGetValue(image, out Version? version) ? version.Sha256 : "unknown";

    private string InspectLocked()
    {
        var text = new StringBuilder(Head(AttoDeployRouteV1.Ok));
        void Put(string key, object value) => text.Append(CultureInfo.InvariantCulture, $"{key}\t{value}\n");
        Put("pid", Environment.ProcessId);
        Put("held_canary", 1);
        Put("rollout_key", 1);
        Put("drain_policy", 1);
        Put("images", _entries.Sum(entry => entry.Images.Count));
        if (_entries.Select(entry => (entry.Target as IAttoCodeDeployTargetV1)?.ProgramCode).FirstOrDefault(code => code is not null) is { } main) Put("main_code", main);
        foreach (Entry entry in _entries)
        {
            AttoDeployStateV1 state = entry.Target.State();
            Put("cohort", entry.Name);
            Put("actor_type", entry.Type);
            Put("epoch", state.Epoch);
            Put("trusted_keys", _trust?.Count ?? 0);
            Put("candidate_bps", state.CandidateBps);
            Put("members", state.StableMembers + state.CandidateMembers);
            Put("on_candidate", state.CandidateMembers);
            Put("stable_unhealthy", state.StableUnhealthy);
            Put("candidate_unhealthy", state.CandidateUnhealthy);
            if (state.Drained is { } drained)
            {
                Put("draining", drained.Draining);
                Put("receives_cancelled", drained.ReceivesCancelled);
                Put("messages_lost", drained.MessagesLost);
            }
            if (state.Arguments.Length != 0) Put("arguments", state.Arguments);
            Put("stable", ImageName(entry, state.Stable, "host"));
            Put("candidate", ImageName(entry, state.Candidate, "none"));
            if (entry.Target is IAttoCodeDeployTargetV1 known)
            {
                if (known.CodeOf(state.Stable) is { } code) Put("stable_code", code);
                if (state.Candidate is { } staged && known.CodeOf(staged) is { } next) Put("candidate_code", next);
            }
            if (state.Candidate is not null && state.KeyArgument != 0) Put("key", $"argument:{state.KeyArgument}");
            if (state.Candidate is not null && state.Drain != AttoDeployDrainV1.Default) Put("drain", state.Drain == AttoDeployDrainV1.Cancel ? "cancel" : "roll-back");
            text.Append(AfterRestart(entry));
            if (state.Canary is not { } canary) continue;
            Put("canary", canary.Phase switch
            {
                AttoDeployCanaryPhaseV1.Running => "running",
                AttoDeployCanaryPhaseV1.RollingBack => "rolling-back",
                AttoDeployCanaryPhaseV1.Promoted => "promoted",
                AttoDeployCanaryPhaseV1.RolledBack => "rolled-back",
                _ => "halted"
            });
            Put("canary_step", $"{canary.Step}/{canary.Steps}");
            Put("canary_samples", canary.Samples);
            Put("canary_failures", canary.Failures);
            if (canary.Held) Put("canary_waiting", canary.Waiting ? 1 : 0);
        }
        return text.ToString();
    }

    private static bool Number(string text, out ulong value) =>
        ulong.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out value);
    private static bool KeyArgument(string text, out ulong argument)
    {
        const string prefix = "argument:";
        argument = 0;
        return text.StartsWith(prefix, StringComparison.Ordinal) && Number(text[prefix.Length..], out argument) && argument != 0;
    }
    /// <summary>What may follow the path of a stage request, each once:
    /// <c>argument:N</c>, <c>drain:cancel</c> or <c>drain:roll-back</c>, and <c>signature:HEX</c>.</summary>
    private static bool StageOptions(string[] options, out ulong argument, out AttoDeployDrainV1 drain, out string signature)
    {
        const string prefix = "signature:";
        (argument, drain, signature) = (0, AttoDeployDrainV1.Default, "");
        foreach (string option in options)
            if (signature.Length == 0 && option.StartsWith(prefix, StringComparison.Ordinal) && option.Length > prefix.Length) signature = option[prefix.Length..];
            else if (drain == AttoDeployDrainV1.Default && option is "drain:cancel" or "drain:roll-back") drain = option == "drain:cancel" ? AttoDeployDrainV1.Cancel : AttoDeployDrainV1.RollBack;
            else if (argument != 0 || !KeyArgument(option, out argument)) return false;
        return true;
    }
    internal static bool Digest(string text) => text.Length == 64 && text.All(char.IsAsciiHexDigitLower);

    /// <summary><c>100,1000,10000</c> and <c>samples,milliseconds,failures</c>, then <c>,held</c> if wanted.</summary>
    private static AttoDeployCanaryPolicyV1? Policy(string steps, string limits)
    {
        const string held = ",held";
        bool waits = limits.EndsWith(held, StringComparison.Ordinal);
        var shares = new List<int>();
        foreach (string step in steps.Split(','))
        {
            if (!Number(step, out ulong bps) || bps > AttoDeployRouteV1.Buckets || shares.Count == AttoDeployCanaryPolicyV1.MaximumSteps) return null;
            shares.Add((int)bps);
        }
        var numbers = new List<long>();
        foreach (string limit in (waits ? limits[..^held.Length] : limits).Split(','))
        {
            if (!Number(limit, out ulong value) || value > long.MaxValue) return null;
            numbers.Add((long)value);
        }
        return numbers is [var samples, var step_, var failures] ? new(shares, samples, step_, failures, waits) : null;
    }

    private static string StatusName(int status) => status switch
    {
        AttoDeployRouteV1.Ok => "OK",
        AttoDeployRouteV1.InvalidArtifact => "INVALID_ARTIFACT",
        AttoDeployRouteV1.Incompatible => "INCOMPATIBLE",
        AttoDeployRouteV1.StaleEpoch => "STALE_EPOCH",
        AttoDeployRouteV1.Busy => "BUSY",
        AttoDeployRouteV1.NoCandidate => "NO_CANDIDATE",
        AttoDeployRouteV1.BadMember => "BAD_MEMBER",
        AttoDeployRouteV1.InvalidArgument => "INVALID_ARGUMENT",
        AttoDeployRouteV1.ResourceLimit => "RESOURCE_LIMIT",
        AttoDeployRouteV1.RollbackUnavailable => "ROLLBACK_UNAVAILABLE",
        AttoDeployRouteV1.NoEligibleRoute => "NO_ELIGIBLE_ROUTE",
        AttoDeployRouteV1.OperationConflict => "OPERATION_CONFLICT",
        AttoDeployRouteV1.ReceiptExpired => "RECEIPT_EXPIRED",
        AttoDeployRouteV1.OutcomeUnknown => "OUTCOME_UNKNOWN",
        _ => "UNRECOGNIZED"
    };

    // ---- The operating system ----
    // .NET has no public call for the owner of a file or for the user at the
    // other end of a socket. These are the functions that it uses itself. The
    // layout of the status is that of .NET 10; if another version changes it,
    // the directory no longer looks private and the endpoint refuses to open.

    internal enum FileKind { Other, Directory, Socket, Regular }

    internal static (FileKind Kind, uint Owner, int Access)? FileOf(string path, bool follow = false)
    {
        Span<byte> status = stackalloc byte[512];
        status.Clear();
        ref byte first = ref MemoryMarshal.GetReference(status);
        if ((follow ? Stat(path, ref first) : LStat(path, ref first)) != 0) return null;
        int mode = MemoryMarshal.Read<int>(status[4..]);
        return ((mode & 0xF000) switch { 0x4000 => FileKind.Directory, 0xC000 => FileKind.Socket, 0x8000 => FileKind.Regular, _ => FileKind.Other },
            MemoryMarshal.Read<uint>(status[8..]), mode & 0x1FF);
    }

    private static uint UserId() => GetEUid();
    private static bool SameUser(Socket client) => GetPeerId(client.SafeHandle, out uint user) == 0 && user == GetEUid();

    [LibraryImport("libSystem.Native", EntryPoint = "SystemNative_LStat", StringMarshalling = StringMarshalling.Utf8)]
    private static partial int LStat(string path, ref byte status);
    [LibraryImport("libSystem.Native", EntryPoint = "SystemNative_Stat", StringMarshalling = StringMarshalling.Utf8)]
    private static partial int Stat(string path, ref byte status);
    [LibraryImport("libSystem.Native", EntryPoint = "SystemNative_GetEUid")]
    private static partial uint GetEUid();
    [LibraryImport("libSystem.Native", EntryPoint = "SystemNative_GetPeerID")]
    private static partial int GetPeerId(SafeHandle socket, out uint user);
}

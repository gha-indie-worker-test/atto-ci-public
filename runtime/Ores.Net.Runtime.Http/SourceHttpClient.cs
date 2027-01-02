using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Ores.Net.Runtime.Http;

// The root owns pool authority. Each request receives one exclusive socket
// lease, physically retired before a pool slot is returned.
internal sealed partial class SourceHttpClientHost : IAsyncDisposable
{
    private readonly SocketReadinessReactor _reactor;
    private readonly HostContinuationScheduler _scheduler;
    private readonly CancellationToken _root;
    private readonly Dictionary<string, Pool> _pools = new(StringComparer.Ordinal);
    private readonly object _gate = new();
    private readonly HashSet<Lease> _active = [];
    private readonly List<Task> _operations = [];
    private bool _closed;
    private int _opening, _configuredConnections, _configuredWaiters;
    // The transport owns framing and every hop-by-hop field.
    private static readonly HashSet<string> TransportHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Host", "Connection", "Content-Length", "Transfer-Encoding",
        "Keep-Alive", "Proxy-Connection", "TE", "Trailer", "Upgrade"
    };
    // Waiting requests are bounded for each origin, and by the admission of the listener.
    private const int RootConnectionLimit = 256, RootOpeningLimit = 8192, PoolWaiterLimit = 1024;
    // Same total decoded bound as the LLVM client for a body that the guest reads.
    private const long MaxBodyBytes = 8 * 1024 * 1024;

    internal SourceHttpClientHost(SocketReadinessReactor reactor, HostContinuationScheduler scheduler, CancellationToken root)
    { _reactor = reactor; _scheduler = scheduler; _root = root; }

    internal GuestError? Configure(string origin, long connections, long waiters, long idle, long age, long timeout)
    {
        try
        {
            if (!origin.StartsWith("http://", StringComparison.Ordinal)) throw new ArgumentException("Expected HTTP origin");
            string endpoint = SourceProcessLaunch.ParseEndpoint(origin[7..]);
            if (endpoint.EndsWith(":0", StringComparison.Ordinal) || connections is < 1 or > 64 ||
                waiters is < 0 or > PoolWaiterLimit || idle is < 1 or > 600000 || age < idle || age > 3600000 ||
                timeout is < 1 or > 120000)
                throw new ArgumentException("Invalid HTTP pool limits");
            lock (_gate)
            {
                if (_closed || _pools.Count >= 8 || _pools.ContainsKey(endpoint) ||
                    _configuredConnections + connections > RootConnectionLimit || _configuredWaiters + waiters > RootOpeningLimit)
                    return Error("ResourceLimitError", "Origin pool configuration exhausted or duplicated");
                _pools.Add(endpoint, new Pool(_reactor, (int)connections, (int)waiters, idle, age, timeout));
                _configuredConnections += (int)connections;
                _configuredWaiters += (int)waiters;
            }
            return null;
        }
        catch (Exception error) when (error is ArgumentException or UnauthorizedAccessException)
        { return Error("HttpError", error.Message); }
    }

    internal Task<SourceClientResponse> Request(string method, string url,
        IReadOnlyList<KeyValuePair<string, string>> headers, SourceHttpMail? owner, CancellationToken cancellation,
        InboundRequest? inbound = null)
    {
        if (Interlocked.Increment(ref _opening) > RootOpeningLimit)
        {
            Interlocked.Decrement(ref _opening);
            return Task.FromException<SourceClientResponse>(GuestResults.Throw(Error("ResourceLimitError", "HTTP root opening quota exceeded")));
        }
        try
        {
            return Run(async () =>
            {
                try { return await OpenAsync(method, url, headers, owner, cancellation, inbound); }
                finally { Interlocked.Decrement(ref _opening); }
            });
        }
        catch
        {
            Interlocked.Decrement(ref _opening);
            throw;
        }
    }

    private async Task<SourceClientResponse> OpenAsync(string method, string url,
        IReadOnlyList<KeyValuePair<string, string>> headers, SourceHttpMail? owner, CancellationToken cancellation,
        InboundRequest? inbound)
    {
        Pool pool;
        string endpoint, target;
        try
        {
            if (!url.StartsWith("http://", StringComparison.Ordinal)) throw new ArgumentException("Only numeric loopback HTTP is supported");
            int slash = url.IndexOf('/', 7);
            endpoint = SourceProcessLaunch.ParseEndpoint(slash < 0 ? url[7..] : url[7..slash]);
            target = slash < 0 ? "/" : url[slash..];
            if (!SourceProcessLaunch.CanConnect(endpoint))
                throw GuestResults.Throw(Error("PermissionError", "Outbound HTTP connection was not granted"));
            lock (_gate)
            {
                if (_closed || !_pools.TryGetValue(endpoint, out pool!))
                    throw GuestResults.Throw(Error("HttpError", "Origin pool is not configured"));
            }
            if (!(method is "GET" or "HEAD" || inbound is not null && method is "POST" or "PUT" or "PATCH" or "DELETE" or "OPTIONS") || target.Length > 4096 || target.AsSpan().ContainsAnyExceptInRange('!', '~') || target.Contains('#') ||
                headers.Count > 128)
                throw new ArgumentException("Invalid HTTP request metadata");
        }
        catch (Exception error) when (error is ArgumentException or UnauthorizedAccessException)
        { throw GuestResults.Throw(Error("HttpError", error.Message)); }

        byte[] request = RequestHead(method, endpoint, target, headers, inbound);
        var lease = new Lease(this, pool, owner, cancellation);
        try
        {
            lock (_gate)
            {
                if (_closed) throw new OperationCanceledException(_root);
                _active.Add(lease);
            }
            await lease.OpenAsync(endpoint, method, request, inbound);
            cancellation.ThrowIfCancellationRequested();
            return new SourceClientResponse(lease);
        }
        catch (Exception error)
        {
            await lease.CloseAsync(false);
            throw lease.Translate(error);
        }
    }

    // Caller holds _gate. Not for each one, because the list is as long as
    // there are requests.
    private void PurgeOperations()
    {
        if (_operations.Count < _purgeAt) return;
        _operations.RemoveAll(task => task.IsCompleted);
        _purgeAt = Math.Max(64, 2 * _operations.Count);
    }
    private int _purgeAt = 64;

    internal Task<T> Run<T>(Func<Task<T>> operation)
    {
        lock (_gate)
        {
            if (_closed) throw new OperationCanceledException(_root);
            PurgeOperations();
            Task<T> task = Task.Factory.StartNew(operation, CancellationToken.None,
                TaskCreationOptions.DenyChildAttach, _scheduler).Unwrap();
            _operations.Add(task);
            return task;
        }
    }

    internal Task Run(Func<Task> operation)
    {
        lock (_gate)
        {
            if (_closed) throw new OperationCanceledException(_root);
            PurgeOperations();
            Task task = _scheduler.Run(operation);
            _operations.Add(task);
            return task;
        }
    }
    internal static GuestError Error(string kind, string message) => new(kind, message);
    internal static bool Token(char c) => char.IsAsciiLetterOrDigit(c) || "!#$%&'*+-.^_`|~".Contains(c);

    private void QueueRetirement(Lease lease)
    {
        lock (_gate)
        {
            if (_closed) return;
            Run(() => lease.CloseAsync(false));
        }
    }

    public async ValueTask DisposeAsync()
    {
        Task[] operations;
        lock (_gate) { _closed = true; operations = _operations.ToArray(); }
        // First fence submissions and join scheduler-bound operations, including
        // opens cancelled before a lease was published. Only then dispose pools.
        foreach (Task operation in operations)
        {
            try { await operation; }
            catch (OperationCanceledException) when (_root.IsCancellationRequested) { }
            catch (GuestThrowSignal) { }
        }
        Lease[] active;
        lock (_gate) active = _active.ToArray();
        foreach (var lease in active) await lease.CloseAsync(false);
        lock (_gate)
        {
            _operations.Clear();
            foreach (var pool in _pools.Values) pool.Dispose();
        }
    }

    internal sealed class Connection(Socket socket)
    {
        internal Socket Socket { get; } = socket;
        internal long Created { get; } = Environment.TickCount64;
        /// <summary>What one lease at a time reads from the origin.</summary>
        internal byte[] Input { get; } = GC.AllocateUninitializedArray<byte>(8192, pinned: true);
        internal long IdleSince { get; set; }
        internal long IdleGeneration { get; set; }
        internal SocketReadinessReactor.Watch? Expiry { get; set; }
        /// <summary>Of the carrier that used it last. It watches it while it is idle.</summary>
        internal SocketReadinessReactor? Reactor { get; set; }
        internal bool DisposeAfterWatch { get; set; }
    }

    internal sealed class Pool(SocketReadinessReactor reactor, int capacity, int waiters, long idle, long age, long timeout) : IDisposable
    {
        private int _free = capacity;
        private readonly LinkedList<TaskCompletionSource> _waiting = [];
        internal readonly List<Connection> Idle = [];
        internal readonly object Gate = new();
        internal readonly long IdleMilliseconds = idle, AgeMilliseconds = age, TimeoutMilliseconds = timeout;

        // Admission is FIFO within the origin: a released slot is handed to
        // the oldest waiter and never becomes free while anybody waits.
        internal async Task EnterAsync(CancellationToken cancellation)
        {
            LinkedListNode<TaskCompletionSource> waiter;
            lock (Gate)
            {
                if (_free != 0) { --_free; return; }
                if (_waiting.Count >= waiters)
                    throw GuestResults.Throw(Error("ResourceLimitError", "Origin pool queue is full"));
                waiter = _waiting.AddLast(new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously));
            }
            using var registration = cancellation.Register(() =>
            {
                lock (Gate)
                {
                    if (waiter.List is null) return;
                    _waiting.Remove(waiter);
                }
                waiter.Value.TrySetCanceled(cancellation);
            });
            await waiter.Value.Task;
        }
        internal void Leave()
        {
            TaskCompletionSource next;
            lock (Gate)
            {
                if (_waiting.First is not { } first) { ++_free; return; }
                _waiting.Remove(first);
                next = first.Value;
            }
            next.TrySetResult();
        }

        // Caller holds Gate. The poll thread may still have a cancelled
        // socket in its Select snapshot, where disposal would fail the shared
        // reactor. The cancelled watch's publisher then disposes it instead.
        private void Discard(Connection connection)
        {
            if (connection.Expiry is { } expiry && connection.Reactor!.Cancel(expiry)) connection.DisposeAfterWatch = true;
            else connection.Socket.Dispose();
        }
        internal Connection? Take()
        {
            lock (Gate)
            {
                while (Idle.Count != 0)
                {
                    // The one that this carrier used last, if there is one. Then
                    // no other carrier has to wake, and the rest can expire.
                    SocketReadinessReactor local = reactor.Local;
                    int at = Idle.Count - 1;
                    while (at > 0 && !ReferenceEquals(Idle[at].Reactor, local)) --at;
                    if (!ReferenceEquals(Idle[at].Reactor, local)) at = Idle.Count - 1;
                    Connection next = Idle[at];
                    Idle.RemoveAt(at);
                    ++next.IdleGeneration;
                    long now = Environment.TickCount64;
                    // Nobody waits for the end of this watch, so the carrier that
                    // has it need not wake to see it.
                    if (now - next.IdleSince < IdleMilliseconds && now - next.Created < AgeMilliseconds &&
                        next.Expiry is { } expiry && next.Reactor!.Cancel(expiry, wake: false))
                    {
                        next.Expiry = null;
                        return next;
                    }
                    Discard(next);
                }
                return null;
            }
        }
        internal void Return(Connection connection, bool reusable)
        {
            lock (Gate)
            {
                connection.IdleSince = Environment.TickCount64;
                long generation = ++connection.IdleGeneration;
                long ageRemaining = AgeMilliseconds - (connection.IdleSince - connection.Created);
                if (reusable && ageRemaining > 0)
                {
                    // A readable idle socket is stale (peer EOF or unexpected
                    // octets). Expiry and liveness share one root reactor watch.
                    connection.Reactor = reactor.Local;
                    connection.Expiry = connection.Reactor.TryWatch(connection.Socket, SelectMode.SelectRead,
                        TimeSpan.FromMilliseconds(Math.Min(IdleMilliseconds, ageRemaining)), state =>
                        {
                            lock (Gate)
                            {
                                if (state == SocketReadiness.Cancelled)
                                {
                                    if (connection.DisposeAfterWatch) connection.Socket.Dispose();
                                    return;
                                }
                                if (connection.IdleGeneration == generation && Idle.Remove(connection)) connection.Socket.Dispose();
                            }
                        });
                    if (connection.Expiry is not null) { Idle.Add(connection); return; }
                }
                connection.Socket.Dispose();
            }
        }
        public void Dispose()
        {
            lock (Gate)
            {
                foreach (Connection connection in Idle) Discard(connection);
                Idle.Clear();
            }
        }
    }

    internal sealed partial class Lease
    {
        private readonly SourceHttpClientHost _host;
        private readonly SocketReadinessReactor _reactor;
        private readonly Pool _pool;
        private readonly SourceHttpMail? _owner;
        private readonly CancellationToken _caller;
        private readonly CancellationTokenSource _stop;
        private readonly CancellationTokenRegistration _stopped;
        private readonly CarrierTransfer _transfer;
        private SocketReadinessReactor.Watch? _timer;
        // Of the connection, so that no request allocates it.
        private byte[] _input => _connection!.Input;
        private int _begin, _end, _chunks;
        private bool _slot, _closed, _eof, _chunked, _closeDelimited, _connectionClose;
        private long _remaining, _received;
        private Connection? _connection;
        private readonly SemaphoreSlim _operation = new(1, 1);
        private CancellationTokenRegistration _retirement;
        private int _reading;
        private readonly object _closeGate = new();
        private Task? _explicitClose;
        internal long Status { get; private set; }
        /// <summary>Every field of the final response, in order and with its duplicates.</summary>
        internal List<KeyValuePair<string, string>> Fields { get; } = [];
        internal List<string> Values(string name)
        {
            var values = new List<string>();
            foreach (var (key, value) in Fields) if (key.Equals(name, StringComparison.OrdinalIgnoreCase)) values.Add(value);
            return values;
        }

        internal Lease(SourceHttpClientHost host, Pool pool, SourceHttpMail? owner, CancellationToken caller)
        {
            _host = host; _pool = pool; _owner = owner; _caller = caller;
            _stop = CancellationTokenSource.CreateLinkedTokenSource(host._root, caller);
            _reactor = host._reactor.Local;
            _transfer = new CarrierTransfer(_reactor);
            _stopped = _stop.Token.UnsafeRegister(static transfer => ((CarrierTransfer)transfer!).Cancel(), _transfer);
        }

        internal void ValidateOwner() => _owner?.ValidateHttpClientOwner();
        internal Exception Translate(Exception error)
        {
            if (_caller.IsCancellationRequested || _host._root.IsCancellationRequested)
                return new OperationCanceledException("Source HTTP owner retired", error, _caller);
            if (error is GuestThrowSignal) return error;
            if (error is IOException or SocketException or OperationCanceledException or ArgumentException)
                return GuestResults.Throw(Error("HttpError", error.Message));
            return error;
        }

        internal async Task OpenAsync(string endpoint, string method, byte[] request, InboundRequest? inbound)
        {
            await _operation.WaitAsync();
            try
            {
                if (_closed) throw new OperationCanceledException(_caller);
                await AcquireAsync(endpoint, inbound);
                await ExchangeAsync(method, request, inbound);
                Publish();
            }
            finally { _operation.Release(); }
        }

        // Linux takes an upload of megabytes at once, also when the origin reads
        // none of it. The request would look sent, and a connection that the
        // origin is about to close would go back to the pool.
        private static void LimitUnsent(Socket socket)
        {
            const int tcp = 6, notSentLowWater = 25;
            if (OperatingSystem.IsLinux()) socket.SetRawSocketOption(tcp, notSentLowWater, BitConverter.GetBytes(128 * 1024));
        }

        private async Task AcquireAsync(string endpoint, InboundRequest? inbound)
        {
            _timer = _reactor.TryTimer(TimeSpan.FromMilliseconds(inbound?.Within(_pool.TimeoutMilliseconds) ?? _pool.TimeoutMilliseconds),
                state => { if (state == SocketReadiness.Ready) try { _stop.Cancel(); } catch (ObjectDisposedException) { } });
            if (_timer is null) throw GuestResults.Throw(Error("ResourceLimitError", "HTTP timeout admission exhausted"));
            await _pool.EnterAsync(_stop.Token);
            _slot = true;
            _stop.Token.ThrowIfCancellationRequested();
            _connection = _pool.Take();
            if (_connection is null)
            {
                var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
                    { Blocking = false, NoDelay = true };
                _connection = new Connection(socket);
                LimitUnsent(socket);
                int port = int.Parse(endpoint.AsSpan(10), CultureInfo.InvariantCulture);
                if (!_reactor.BeginConnect(socket, new IPEndPoint(IPAddress.Loopback, port)))
                {
                    await _transfer.WaitAsync(socket, SelectMode.SelectWrite);
                    if ((int)socket.GetSocketOption(SocketOptionLevel.Socket, SocketOptionName.Error)! != 0)
                        throw new IOException("HTTP origin connect failed");
                }
            }
        }

        // Once headers are published, cancellation owns physical cleanup even
        // if no further source receive turn occurs.
        internal void Publish()
        {
            _retirement = _stop.Token.Register(() => _host.QueueRetirement(this));
        }

        private async ValueTask<bool> FillAsync(bool expected = true)
        {
            if (_begin < _end) return true;
            _begin = 0; _end = 0;
            _end = await _transfer.ReadAsync(_connection!.Socket, _input, expected);
            return _end != 0;
        }

        // A whole line is nearly always there already.
        private ValueTask<string> LineAsync(int limit)
        {
            ReadOnlySpan<byte> buffered = _input.AsSpan(_begin, _end - _begin);
            int length = buffered.IndexOfAnyExceptInRange((byte)32, (byte)126);
            while (length >= 0 && buffered[length] == 9)
            {
                int next = buffered[(length + 1)..].IndexOfAnyExceptInRange((byte)32, (byte)126);
                length = next < 0 ? -1 : length + 1 + next;
            }
            if (length < 0 || length > limit || length + 1 >= buffered.Length || buffered[length] != 13 || buffered[length + 1] != 10)
                return new(SlowLineAsync(limit));
            _begin += length + 2;
            return new(Encoding.ASCII.GetString(buffered[..length]));
        }

        private async Task<string> SlowLineAsync(int limit)
        {
            var line = new StringBuilder();
            while (await FillAsync())
            {
                byte value = _input[_begin++];
                if (value == 13)
                {
                    if (!await FillAsync() || _input[_begin++] != 10) throw new IOException("Malformed HTTP line ending");
                    return line.ToString();
                }
                if (value == 10 || (value < 32 && value != 9) || value >= 127 || line.Length >= limit)
                    throw new IOException("Invalid or oversized HTTP line");
                line.Append((char)value);
            }
            throw new IOException("Truncated HTTP line");
        }

        internal async Task ReadHeadersAsync(string method)
        {
            // The origin has only just got the request.
            await FillAsync(expected: false);
            for (int interim = 0; ; ++interim)
            {
                if (interim > 4) throw new IOException("Too many informational HTTP responses");
                string statusLine = await LineAsync(8192);
                if (!statusLine.StartsWith("HTTP/1.1 ", StringComparison.Ordinal) || statusLine.Length < 12 ||
                    !long.TryParse(statusLine.AsSpan(9, 3), NumberStyles.None, CultureInfo.InvariantCulture, out long status) ||
                    status is < 100 or > 599 || (statusLine.Length > 12 && statusLine[12] != ' '))
                    throw new IOException("Malformed HTTP response status");
                Status = status; Fields.Clear();
                int bytes = statusLine.Length + 2;
                for (int fields = 0; ; ++fields)
                {
                    string line = await LineAsync(8192);
                    bytes += line.Length + 2;
                    if (bytes > 8192 || fields > 64) throw new IOException("HTTP response headers exceed quota");
                    if (line.Length == 0) break;
                    int colon = line.IndexOf(':');
                    if (colon <= 0 || !line[..colon].All(Token)) throw new IOException("Invalid HTTP response header");
                    string name = line[..colon], value = line[(colon + 1)..].Trim(' ', '\t');
                    Fields.Add(new(name, value));
                }
                if (status >= 200) break;
                if (status == 101) throw new IOException("Protocol upgrade is unsupported");
            }
            string? length = null, coding = null;
            foreach (var (name, value) in Fields)
            {
                if (name.Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
                    length = length is null ? value : throw new IOException("Ambiguous HTTP response framing");
                else if (name.Equals("Transfer-Encoding", StringComparison.OrdinalIgnoreCase))
                    coding = coding is null ? value : throw new IOException("Ambiguous HTTP response framing");
                else if (name.Equals("Connection", StringComparison.OrdinalIgnoreCase))
                    _connectionClose |= value.Split(',').Any(part => part.Trim().Equals("close", StringComparison.OrdinalIgnoreCase));
            }
            if (length is not null && coding is not null) throw new IOException("Ambiguous HTTP response framing");
            if (coding is not null && !coding.Equals("chunked", StringComparison.OrdinalIgnoreCase))
                throw new IOException("Unsupported HTTP transfer coding");
            _chunked = coding is not null;
            if (length is not null)
            {
                if (!long.TryParse(length, NumberStyles.None, CultureInfo.InvariantCulture, out _remaining))
                    throw new IOException("Invalid HTTP response length");
                _declared = _remaining;
            }
            if (method == "HEAD" || Status is 204 or 304) { _eof = _bodyless = true; return; }
            _closeDelimited = length is null && !_chunked;
            if (!_chunked && !_closeDelimited && _remaining == 0) _eof = true;
        }

        private static Exception BodyLimit() =>
            GuestResults.Throw(Error("ResourceLimitError", "HTTP response body exceeds quota"));

        internal Task<T> Read<T>(long maximum, Func<long[], T> convert)
        {
            ValidateOwner();
            if (maximum is < 1 or > 8192) throw GuestResults.Throw(Error("ResourceLimitError", "HTTP chunk size exceeds quota"));
            if (Interlocked.Exchange(ref _reading, 1) != 0)
                throw GuestResults.Throw(Error("ResourceLimitError", "HTTP body already has an admitted read"));
            try
            {
                return _host.Run(async () =>
                {
                    await _operation.WaitAsync();
                    try { return convert(await ReadAsync((int)maximum)); }
                    catch (Exception error) { throw Translate(error); }
                    finally { _operation.Release(); Volatile.Write(ref _reading, 0); }
                });
            }
            catch { Volatile.Write(ref _reading, 0); throw; }
        }

        private async Task<long[]> ReadAsync(int maximum)
        {
            if (_closed) throw new IOException("HTTP body is closed");
            _stop.Token.ThrowIfCancellationRequested();
            if (_eof) return [];
            if (_chunked && _remaining == 0)
            {
                await NextChunkAsync(32768);
                if (_eof) return [];
            }
            if (!_closeDelimited && _remaining > MaxBodyBytes - _received) throw BodyLimit();
            if (!await FillAsync())
            {
                if (_closeDelimited) { _eof = true; return []; }
                throw new IOException("Truncated HTTP response body");
            }
            int countBytes = Math.Min(maximum, _end - _begin);
            if (!_closeDelimited) countBytes = (int)Math.Min(countBytes, _remaining);
            if (countBytes > MaxBodyBytes - _received) throw BodyLimit();
            _received += countBytes;
            long[] result = new long[countBytes];
            for (int i = 0; i < countBytes; i++) result[i] = _input[_begin++];
            if (!_closeDelimited)
            {
                _remaining -= countBytes;
                if (_remaining == 0)
                {
                    if (_chunked && await LineAsync(0) != "") throw new IOException("Malformed chunk delimiter");
                    if (!_chunked) _eof = true;
                }
            }
            return result;
        }

        // Reads a size line, and everything after the last one.
        private async ValueTask NextChunkAsync(int maximum)
        {
            string line = await LineAsync(1024);
            int semicolon = line.IndexOf(';');
            ReadOnlyMemory<char> size = semicolon < 0 ? line.AsMemory() : line.AsMemory(0, semicolon);
            if (++_chunks > maximum || size.Length == 0 || !long.TryParse(size.Span, NumberStyles.AllowHexSpecifier,
                CultureInfo.InvariantCulture, out _remaining) || _remaining < 0)
                throw new IOException("Invalid HTTP chunk size");
            if (_remaining != 0) return;
            int bytes = 0;
            for (int count = 0; ; ++count)
            {
                string trailer = await LineAsync(8192);
                bytes += trailer.Length + 2;
                if (count > 64 || bytes > 8192) throw new IOException("HTTP trailers exceed quota");
                if (trailer.Length == 0) break;
                int colon = trailer.IndexOf(':');
                if (colon <= 0 || !trailer[..colon].All(Token) ||
                    trailer[..colon].Equals("Content-Length", StringComparison.OrdinalIgnoreCase) ||
                    trailer[..colon].Equals("Transfer-Encoding", StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Invalid HTTP trailer field");
            }
            _eof = true;
        }

        internal Task Close()
        {
            ValidateOwner();
            lock (_closeGate)
            {
                if (_explicitClose is not null) return _explicitClose;
                if (Volatile.Read(ref _reading) != 0)
                    try { _stop.Cancel(); } catch (ObjectDisposedException) { }
                return _explicitClose = _host.Run(() => CloseAsync(true));
            }
        }
        internal async Task CloseAsync(bool allowReuse)
        {
            await _operation.WaitAsync();
            try { Retire(allowReuse); }
            finally { _operation.Release(); }
        }

        // Caller holds _operation, so nothing waits for this socket.
        private void Retire(bool allowReuse)
        {
            if (_closed) return;
            _closed = true;
            _retirement.Unregister();
            _stopped.Unregister();
            if (_timer is not null) _reactor.Cancel(_timer);
            if (_connection is not null) _pool.Return(_connection, allowReuse && _eof && _begin == _end &&
                !_connectionClose && !_closeDelimited && !_stop.IsCancellationRequested);
            if (_slot) _pool.Leave();
            _stop.Dispose();
            lock (_host._gate) _host._active.Remove(this);
        }
    }
}

public sealed class SourceClientResponse
{
    private readonly SourceHttpClientHost.Lease _lease;
    private int _taken;
    internal SourceClientResponse(SourceHttpClientHost.Lease lease) { _lease = lease; }
    public long Status { get { _lease.ValidateOwner(); return _lease.Status; } }
    public string[] HeaderValues(string name)
    {
        _lease.ValidateOwner();
        return _lease.Values(name).ToArray();
    }
    public SourceClientBody TakeBody()
    {
        _lease.ValidateOwner();
        if (Interlocked.Exchange(ref _taken, 1) != 0)
            throw GuestResults.Throw(SourceHttpClientHost.Error("HttpError", "HTTP response body already taken"));
        return new SourceClientBody(_lease);
    }
    public Task Close() => _lease.Close();

    /// <summary>Gives up the whole response, for a host copy of it.</summary>
    internal SourceHttpClientHost.Lease TakeAll(out bool whole)
    {
        whole = Interlocked.Exchange(ref _taken, 1) == 0;
        return _lease;
    }
}

public sealed class SourceClientBody
{
    private readonly SourceHttpClientHost.Lease _lease;
    internal SourceHttpClientHost.Lease Lease => _lease;
    internal SourceClientBody(SourceHttpClientHost.Lease lease) => _lease = lease;
    public Task<T> ReadChunk<T>(long maximum, Func<long[], T> convert) => _lease.Read(maximum, convert);
    public Task Close() => _lease.Close();
}

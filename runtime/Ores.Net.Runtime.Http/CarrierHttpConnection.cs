using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Http;

internal sealed class HttpFramingException(int status) : IOException
{
    internal int Status { get; } = status;
}

/// <summary>Bounded sequential HTTP/1.1 exchanges on a nonblocking socket. Every data
/// plane operation registers with the root actor runtime's readiness service.
/// The connection owns the framing bytes and never grants the socket to guest
/// code. Protocol and admission errors retire the connection; a completed
/// non-pipelined exchange can admit its next request.</summary>
internal sealed class CarrierHttpConnection : IDisposable
{
    private sealed class Transport(Socket socket, SocketReadinessReactor reactor, bool proxy)
    {
        internal bool Proxy { get; } = proxy;
        internal Socket Socket { get; } = socket;
        internal SocketReadinessReactor Reactor { get; } = reactor;
        internal byte[] Input { get; } = new byte[8192];
        internal int Begin, End, Disposed;
    }

    private readonly Transport _transport;
    /// <param name="proxy">Also admit absolute-form targets, and authority-form for CONNECT.</param>
    internal CarrierHttpConnection(Socket socket, SocketReadinessReactor reactor, bool proxy = false)
        : this(new Transport(socket, reactor, proxy)) { }
    private CarrierHttpConnection(Transport transport) => _transport = transport;

    private const int MaxHeaderBytes = 8192;
    private const int MaxLineBytes = 8192;
    private const int MaxHeaderFields = 64;
    private const int MaxChunkCount = 16384;
    private int _started, _nextCreated;
    private bool _closeAfterResponse = true, _finished;
    private int _headerBytes;
    internal long AdmittedNs { get; private set; }
    internal void MarkAdmitted() => AdmittedNs = SourceHttpEnvironment.MonotonicNanoseconds();
    internal string Method { get; private set; } = "";
    internal string Path { get; private set; } = "/";
    internal string Target { get; private set; } = "/";
    internal bool HasStarted => Volatile.Read(ref _started) != 0;
    internal bool CanReuse => _finished && !_closeAfterResponse;
    internal void ForceClose() => _closeAfterResponse = true;

    // Each response-complete exchange retains immutable framing metadata
    // even if its actor has not retired. The next exchange gets a fresh
    // capability over the same carrier-owned socket and input buffer.
    internal CarrierHttpConnection NextRequest()
    {
        if (!CanReuse || Interlocked.Exchange(ref _nextCreated, 1) != 0)
            throw new InvalidOperationException("HTTP exchange cannot be reused");
        return new CarrierHttpConnection(_transport);
    }

    internal Dictionary<string, string> Headers { get; } = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>Every field as it arrived, in order and with its duplicates.</summary>
    internal List<KeyValuePair<string, string>> Fields { get; } = [];
    internal bool BodyChunked { get; private set; }
    internal bool BodyDeclared { get; private set; }

    // ---- Host copies, which write the response themselves. ----

    internal Socket Socket => _transport.Socket;

    /// <summary>After this the exchange can no longer get another response.</summary>
    internal void CommitTransfer()
    {
        if (Interlocked.Exchange(ref _started, 1) != 0)
            throw new InvalidOperationException("HTTP response already started");
    }

    internal void FinishTransfer() => _finished = true;

    /// <summary>What the client sent after the head of a CONNECT request.</summary>
    internal ReadOnlyMemory<byte> TunnelPrefix => _transport.Input.AsMemory(_transport.Begin, _transport.End - _transport.Begin);

    /// <summary>Writes a response head for a copied body and returns its length.</summary>
    /// <param name="contentType">Null if <paramref name="origin"/> has it.</param>
    /// <param name="length">Null for no declared length.</param>
    /// <param name="own">Each replaces every origin field of its name.</param>
    /// <param name="origin">Fields to pass on, except those of the origin's own connection.</param>
    internal int WriteTransferHead(Span<byte> target, int status, string? contentType, long? length, bool chunked,
        Dictionary<string, string> own, List<KeyValuePair<string, string>>? origin)
    {
        var head = new HeadWriter(target);
        head.Add("HTTP/1.1 "u8); head.Add(status); head.Add(" "u8); head.Add(Reason(status)); head.Add("\r\n"u8);
        if (_closeAfterResponse) head.Add("Connection: close\r\n"u8);
        if (contentType is not null) head.Field("Content-Type", contentType);
        if (length is { } declared) { head.Add("Content-Length: "u8); head.Add(declared); head.Add("\r\n"u8); }
        if (chunked) head.Add("Transfer-Encoding: chunked\r\n"u8);
        if (origin is not null)
        {
            HashSet<string>? named = HopByHop.Named(origin);
            foreach (var (name, value) in origin)
                if (!HopByHop.Owns(name) && named?.Contains(name) != true && !own.ContainsKey(name)) head.Field(name, value);
        }
        foreach (var (name, value) in own) head.Field(name, value);
        head.Add("\r\n"u8);
        return head.Length;
    }

    internal async Task<byte[]> ReadRequestAsync(int maximumBody, CancellationToken cancellation)
    {
        string request = await ReadLineAsync(MaxLineBytes, cancellation);
        ParseRequestLine(request);
        _headerBytes = request.Length + 2;
        for (int count = 0;; count++)
        {
            string line = await ReadLineAsync(MaxLineBytes, cancellation);
            _headerBytes += line.Length + 2;
            if (_headerBytes > MaxHeaderBytes) throw new HttpFramingException(400);
            if (line.Length == 0) break;
            if (count >= MaxHeaderFields) throw new HttpFramingException(400);
            int delimiter = line.IndexOf(':');
            if (delimiter <= 0 || !ValidToken(line.AsSpan(0, delimiter)))
                throw new HttpFramingException(400);
            ReadOnlySpan<char> trimmed = line.AsSpan(delimiter + 1).Trim(" \t".AsSpan());
            if (!ValidHeaderValue(trimmed)) throw new HttpFramingException(400);
            string name = line[..delimiter];
            string value = trimmed.ToString();
            Fields.Add(new(name, value));
            if (Headers.TryGetValue(name, out string? previous))
            {
                if (name.Equals("Host", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("Content-Length", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("Transfer-Encoding", StringComparison.OrdinalIgnoreCase))
                    throw new HttpFramingException(400);
                Headers[name] = previous + ", " + value;
            }
            else Headers.Add(name, value);
        }
        if (!Headers.TryGetValue("Host", out string? host) || !ValidAuthority(host))
            throw new HttpFramingException(400);
        bool hasLength = Headers.TryGetValue("Content-Length", out string? lengthText);
        bool chunked = Headers.TryGetValue("Transfer-Encoding", out string? encoding);
        if (chunked && (hasLength || !string.Equals(encoding, "chunked", StringComparison.OrdinalIgnoreCase)))
            throw new HttpFramingException(400);
        // A tunnel has no request body: what follows its head belongs to the other end.
        if (Method == "CONNECT" && (hasLength || chunked)) throw new HttpFramingException(400);
        BodyChunked = chunked;
        BodyDeclared = hasLength;
        int length = 0;
        if (hasLength)
        {
            if (lengthText!.Length == 0 || !ValidDecimal(lengthText))
                throw new HttpFramingException(400);
            if (!int.TryParse(lengthText, NumberStyles.None, CultureInfo.InvariantCulture, out length) ||
                length > maximumBody)
                throw new HttpFramingException(413);
        }
        if (Headers.TryGetValue("Expect", out string? expect))
        {
            if (!string.Equals(expect, "100-continue", StringComparison.OrdinalIgnoreCase))
                throw new HttpFramingException(417);
            await WriteAllAsync("HTTP/1.1 100 Continue\r\n\r\n"u8.ToArray(), cancellation);
        }
        byte[] body = chunked ? await ReadChunkedAsync(maximumBody, cancellation)
            : length == 0 ? Array.Empty<byte>() : new byte[length];
        try
        {
            if (!chunked && body.Length != 0) await ReadExactAsync(body, cancellation);
            bool explicitClose = Headers.TryGetValue("Connection", out string? connection) &&
                ContainsClose(connection);
            // Pipelined extra bytes in this read are never replayed as an
            // independent request. The sequential keepalive contract begins
            // only after an unambiguous complete request and response.
            _closeAfterResponse = explicitClose || _transport.Begin != _transport.End;
            return body;
        }
        catch { CryptographicOperations.ZeroMemory(body); throw; }
    }

    private async Task<byte[]> ReadChunkedAsync(int maximum, CancellationToken cancellation)
    {
        // Store decoded octets only; chunk metadata and trailers have their own
        // separate line/count bounds, even when the decoded body is empty.
        var chunks = new List<byte[]>();
        int decoded = 0;
        try
        {
            for (int count = 0; count < MaxChunkCount; count++)
            {
                string line = await ReadLineAsync(1024, cancellation);
                int extension = line.IndexOf(';');
                string digits = extension < 0 ? line : line[..extension];
                if (digits.Length == 0 || !digits.All(char.IsAsciiHexDigit))
                    throw new HttpFramingException(400);
                if (extension >= 0 && line[(extension + 1)..].Any(c => c < ' ' || c == 127))
                    throw new HttpFramingException(400);
                if (!long.TryParse(digits, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out long size) ||
                    size < 0 || size > maximum - decoded)
                    throw new HttpFramingException(413);
                if (size == 0)
                {
                    int trailerBytes = 0;
                    for (int trailerCount = 0;; trailerCount++)
                    {
                        string trailer = await ReadLineAsync(MaxLineBytes, cancellation);
                        trailerBytes += trailer.Length + 2;
                        if (trailerBytes > MaxHeaderBytes || trailerCount > MaxHeaderFields)
                            throw new HttpFramingException(400);
                        if (trailer.Length == 0)
                        {
                            byte[] body = new byte[decoded];
                            int offset = 0;
                            foreach (byte[] chunk in chunks)
                            {
                                chunk.CopyTo(body, offset);
                                offset += chunk.Length;
                            }
                            return body;
                        }
                        int colon = trailer.IndexOf(':');
                        if (colon <= 0 || !ValidToken(trailer.AsSpan(0, colon)) ||
                            !ValidHeaderValue(trailer.AsSpan(colon + 1)))
                            throw new HttpFramingException(400);
                        string name = trailer[..colon];
                        if (name.Equals("Host", StringComparison.OrdinalIgnoreCase) ||
                            name.Equals("Content-Length", StringComparison.OrdinalIgnoreCase) ||
                            name.Equals("Transfer-Encoding", StringComparison.OrdinalIgnoreCase))
                            throw new HttpFramingException(400);
                    }
                }
                byte[] chunkBytes = new byte[(int)size];
                chunks.Add(chunkBytes);
                decoded += chunkBytes.Length;
                await ReadExactAsync(chunkBytes, cancellation);
                if (await ReadLineAsync(0, cancellation) != "")
                    throw new HttpFramingException(400);
            }
            throw new HttpFramingException(413);
        }
        finally
        {
            foreach (byte[] chunk in chunks) CryptographicOperations.ZeroMemory(chunk);
        }
    }

    private ValueTask<string> ReadLineAsync(int maximum, CancellationToken cancellation)
    {
        // Sequential framing owns this buffer on the control carrier. A
        // complete line is already present for typical persistent requests.
        // Scan invalid delimiters before decoding; use Latin1 to preserve
        // exactly the previous byte-to-char mapping. No retained span or
        // completed Task/line builder is needed for the buffered case.
        ReadOnlySpan<byte> buffered = _transport.Input.AsSpan(_transport.Begin, _transport.End - _transport.Begin);
        int delimiter = buffered.IndexOfAny((byte)'\r', (byte)'\n', (byte)0);
        if (delimiter >= 0)
        {
            if (delimiter > maximum || buffered[delimiter] != '\r') throw new HttpFramingException(400);
            if (delimiter + 1 < buffered.Length)
            {
                if (buffered[delimiter + 1] != '\n') throw new HttpFramingException(400);
                string line = delimiter == 0 ? string.Empty : Encoding.Latin1.GetString(buffered[..delimiter]);
                _transport.Begin += delimiter + 2;
                return ValueTask.FromResult(line);
            }
        }
        else if (buffered.Length > maximum) throw new HttpFramingException(400);
        // A split CR/LF or incomplete line uses the existing bounded read
        // state machine, without consuming any prefix in the fast probe.
        return new ValueTask<string>(ReadLineSlowAsync(maximum, cancellation));
    }

    private async Task<string> ReadLineSlowAsync(int maximum, CancellationToken cancellation)
    {
        var line = new StringBuilder();
        while (true)
        {
            if (_transport.Begin == _transport.End)
            {
                await FillAsync(cancellation);
                cancellation.ThrowIfCancellationRequested();
            }
            byte next = _transport.Input[_transport.Begin++];
            if (next == '\r')
            {
                if (_transport.Begin == _transport.End)
                {
                    await FillAsync(cancellation);
                    cancellation.ThrowIfCancellationRequested();
                }
                if (_transport.Input[_transport.Begin++] != '\n') throw new HttpFramingException(400);
                return line.ToString();
            }
            if (next == '\n' || next == 0) throw new HttpFramingException(400);
            if (line.Length >= maximum) throw new HttpFramingException(400);
            line.Append((char)next);
        }
    }

    private async Task ReadExactAsync(Memory<byte> target, CancellationToken cancellation)
    {
        while (!target.IsEmpty)
        {
            if (_transport.Begin == _transport.End)
            {
                await FillAsync(cancellation);
                cancellation.ThrowIfCancellationRequested();
            }
            int count = Math.Min(target.Length, _transport.End - _transport.Begin);
            _transport.Input.AsMemory(_transport.Begin, count).CopyTo(target);
            _transport.Begin += count;
            target = target[count..];
        }
    }

    // The readiness publisher may commit private buffer bounds and publish
    // completion, but cannot enter framing or guest code. The caller's
    // ordinary asynchronous continuation remains on its host scheduler.
    internal Task FillAsync(CancellationToken cancellation)
    {
        if (TaskScheduler.Current is not HostContinuationScheduler scheduler ||
            !_transport.Reactor.IsMemberOf(scheduler.Reactor))
            throw new InvalidOperationException("HTTP refill requires its owning host carrier");
        return new FillOperation(_transport, cancellation, scheduler).Start();
    }

    private sealed class FillOperation(Transport transport, CancellationToken cancellation,
        HostContinuationScheduler scheduler)
    {
        private readonly object _gate = new();
        private readonly TaskCompletionSource _completion = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private SocketReadinessReactor.Watch? _watch;
        private CancellationTokenRegistration _registration;

        internal Task Start()
        {
            lock (_gate)
            {
                cancellation.ThrowIfCancellationRequested();
                Arm();
                // A readiness publisher racing this registration cannot
                // retire the operation before the exact watch is bound.
                _registration = cancellation.UnsafeRegister(static state => ((FillOperation)state!).Cancel(), this);
            }
            return _completion.Task;
        }

        private void Cancel()
        {
            lock (_gate)
            {
                if (_watch is { } watch) transport.Reactor.Cancel(watch);
            }
        }

        private void Arm() =>
            _watch = transport.Reactor.TryRead(transport.Socket, transport.Input, Timeout.InfiniteTimeSpan, Publish)
                ?? throw new IOException("HTTP readiness admission exhausted");

        private void Publish(SocketReadiness state, int count)
        {
            Exception? failure = null;
            lock (_gate)
            {
                _watch = null;
                try
                {
                    cancellation.ThrowIfCancellationRequested();
                    if (state == SocketReadiness.Retry)
                    {
                        // Rearm an advisory readiness miss on the same host
                        // scheduler as before. The delivering watch still
                        // occupies its reservation until this publisher exits.
                        _ = scheduler.Run(RearmAsync);
                        return;
                    }
                    if (state != SocketReadiness.Ready)
                        throw new IOException($"HTTP socket readiness ended: {state}");
                    transport.Begin = 0;
                    transport.End = count;
                    if (count == 0) throw new EndOfStreamException("HTTP peer closed during framing");
                }
                catch (Exception error) { failure = error; }
            }
            Complete(failure);
        }

        private Task RearmAsync()
        {
            Exception? failure;
            lock (_gate)
            {
                try
                {
                    cancellation.ThrowIfCancellationRequested();
                    Arm();
                    return Task.CompletedTask;
                }
                catch (Exception error) { failure = error; }
            }
            Complete(failure);
            return Task.CompletedTask;
        }

        private void Complete(Exception? failure)
        {
            // Cancellation can race the last publisher. Unregister without
            // waiting on its callback; the callback can only cancel the
            // exact watch under the gate, which is already cleared here.
            _registration.Unregister();
            if (failure is OperationCanceledException && cancellation.IsCancellationRequested)
                _completion.TrySetCanceled(cancellation);
            else if (failure is not null)
                _completion.TrySetException(failure);
            else
                _completion.TrySetResult();
        }
    }

    internal async Task WriteResponseAsync(int status, string contentType, ReadOnlyMemory<byte> body,
        IReadOnlyDictionary<string, string> headers, CancellationToken cancellation)
    {
        if (Interlocked.Exchange(ref _started, 1) != 0)
            throw new InvalidOperationException("HTTP response already started");
        var head = new StringBuilder();
        head.Append("HTTP/1.1 ").Append(status.ToString(CultureInfo.InvariantCulture))
            .Append(' ').Append(Reason(status)).Append("\r\n");
        if (_closeAfterResponse) head.Append("Connection: close\r\n");
        if (!string.IsNullOrEmpty(contentType))
            head.Append("Content-Type: ").Append(contentType).Append("\r\n");
        if (status is not (204 or 304))
            head.Append("Content-Length: ").Append((status == 205 ? 0 : body.Length).ToString(CultureInfo.InvariantCulture)).Append("\r\n");
        foreach (var (name, value) in headers)
            head.Append(name).Append(": ").Append(value).Append("\r\n");
        head.Append("\r\n");
        string header = head.ToString();
        bool sendBody = Method != "HEAD" && status is not (204 or 205 or 304);
        // Small responses fit in one bounded transport segment. Keeping its
        // buffer alive until the readiness publisher retires removes the
        // extra header/body watch and continuation without changing framing.
        int headerBytes = Encoding.ASCII.GetByteCount(header);
        const int maxCombinedResponseBytes = 4096;
        if (sendBody && !body.IsEmpty && body.Length <= maxCombinedResponseBytes - headerBytes)
        {
            byte[] combined = new byte[headerBytes + body.Length];
            try
            {
                Encoding.ASCII.GetBytes(header.AsSpan(), combined);
                body.Span.CopyTo(combined.AsSpan(headerBytes));
                await WriteAllAsync(combined, cancellation, tryImmediate: true);
            }
            finally { CryptographicOperations.ZeroMemory(combined); }
        }
        else
        {
            await WriteAllAsync(Encoding.ASCII.GetBytes(header), cancellation);
            if (sendBody) await WriteAllAsync(body, cancellation);
        }
        _finished = true;
    }

    /// <summary>After an error response, end the send side and discard a
    /// bounded amount of the refused request so the close is not a reset.</summary>
    internal async Task DrainRefusedRequestAsync(CancellationToken cancellation)
    {
        const int maximumDiscarded = 256 * 1024;
        try { _transport.Socket.Shutdown(SocketShutdown.Send); }
        catch (SocketException) { return; }
        int discarded = 0;
        try
        {
            while (discarded < maximumDiscarded)
            {
                discarded += _transport.End - _transport.Begin;
                _transport.Begin = _transport.End;
                await FillAsync(cancellation);
            }
        }
        catch (EndOfStreamException) { }
        finally { CryptographicOperations.ZeroMemory(_transport.Input); }
    }

    internal async Task StartChunkedAsync(int status, string contentType,
        IReadOnlyDictionary<string, string> headers, CancellationToken cancellation)
    {
        if (Interlocked.Exchange(ref _started, 1) != 0)
            throw new InvalidOperationException("HTTP response already started");
        var head = new StringBuilder();
        head.Append("HTTP/1.1 ").Append(status.ToString(CultureInfo.InvariantCulture)).Append(' ')
            .Append(Reason(status)).Append("\r\n");
        if (_closeAfterResponse) head.Append("Connection: close\r\n");
        head.Append("Content-Type: ").Append(contentType).Append("\r\n");
        if (Method != "HEAD" && status is not (204 or 205 or 304))
            head.Append("Transfer-Encoding: chunked\r\n");
        foreach (var (name, value) in headers)
            head.Append(name).Append(": ").Append(value).Append("\r\n");
        head.Append("\r\n");
        await WriteAllAsync(Encoding.ASCII.GetBytes(head.ToString()), cancellation);
    }

    internal async Task WriteChunkAsync(ReadOnlyMemory<byte> body, int status, CancellationToken cancellation)
    {
        if (body.IsEmpty || Method == "HEAD" || status is 204 or 205 or 304) return;
        byte[] framing = Encoding.ASCII.GetBytes(body.Length.ToString("X", CultureInfo.InvariantCulture) + "\r\n");
        await WriteAllAsync(framing, cancellation);
        await WriteAllAsync(body, cancellation);
        await WriteAllAsync("\r\n"u8.ToArray(), cancellation);
    }

    internal async Task FinishChunkedAsync(int status, CancellationToken cancellation)
    {
        if (Method != "HEAD" && status is not (204 or 205 or 304))
            await WriteAllAsync("0\r\n\r\n"u8.ToArray(), cancellation);
        _finished = true;
    }

    private async Task WriteAllAsync(ReadOnlyMemory<byte> bytes, CancellationToken cancellation, bool tryImmediate = false)
    {
        // For a bounded fixed response, attempt one nonblocking write on
        // the host carrier before parking. A partial write or WouldBlock
        // keeps the remaining suffix on the ordinary one-shot readiness path.
        if (tryImmediate && !bytes.IsEmpty)
        {
            cancellation.ThrowIfCancellationRequested();
            SocketReadiness outcome = _transport.Reactor.TryWriteOnCarrier(_transport.Socket, bytes.Span, out int count);
            cancellation.ThrowIfCancellationRequested();
            if (outcome == SocketReadiness.Ready)
            {
                if (count == 0) throw new IOException("HTTP peer stopped accepting response bytes");
                bytes = bytes[count..];
            }
            else if (outcome != SocketReadiness.Retry)
                throw new IOException($"HTTP socket readiness ended: {outcome}");
        }
        while (!bytes.IsEmpty)
        {
            int written = await TransferWriteAsync(bytes[..Math.Min(bytes.Length, 65536)], cancellation);
            if (written == 0) throw new IOException("HTTP peer stopped accepting response bytes");
            bytes = bytes[written..];
        }
    }

    private async Task<int> TransferWriteAsync(ReadOnlyMemory<byte> bytes, CancellationToken cancellation)
    {
        // The response path retains its owned payload until the final readiness publisher.
        while (true)
        {
            cancellation.ThrowIfCancellationRequested();
            var completion = new TaskCompletionSource<(SocketReadiness State, int Count)>(
                TaskCreationOptions.RunContinuationsAsynchronously);
            void Publish(SocketReadiness state, int count) => completion.TrySetResult((state, count));
            SocketReadinessReactor.Watch? watch =
                _transport.Reactor.TryWrite(_transport.Socket, bytes, Timeout.InfiniteTimeSpan, Publish);
            if (watch is null) throw new IOException("HTTP readiness admission exhausted");
            using var registration = cancellation.Register(() => _transport.Reactor.Cancel(watch));
            var result = await completion.Task;
            cancellation.ThrowIfCancellationRequested();
            if (result.State == SocketReadiness.Ready) return result.Count;
            if (result.State != SocketReadiness.Retry)
                throw new IOException($"HTTP socket readiness ended: {result.State}");
        }
    }

    private void ParseRequestLine(string request)
    {
        ReadOnlySpan<char> line = request.AsSpan();
        int first = line.IndexOf(' ');
        if (first <= 0 || !ValidToken(line[..first])) throw new HttpFramingException(400);
        ReadOnlySpan<char> rest = line[(first + 1)..];
        int second = rest.IndexOf(' ');
        if (second <= 0 || !rest[(second + 1)..].SequenceEqual("HTTP/1.1"))
            throw new HttpFramingException(400);
        ReadOnlySpan<char> target = rest[..second];
        foreach (char c in target)
            if (c <= ' ' || c >= 127 || c == '#') throw new HttpFramingException(400);
        Method = line[..first].ToString();
        Target = target.ToString();
        string path = Target;
        if (!_transport.Proxy)
        {
            if (target[0] != '/') throw new HttpFramingException(400);
        }
        else if (Method == "CONNECT")
        {
            // Authority-form: a host and always a port.
            int port = Target.LastIndexOf(':');
            if (port <= 0 || port == Target.Length - 1 || Target[port - 1] == ':' || !ValidAuthority(Target))
                throw new HttpFramingException(400);
            path = "/";
        }
        else if (target[0] != '/')
        {
            if (!target.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) throw new HttpFramingException(400);
            int end = target[7..].IndexOfAny('/', '?');
            if (!ValidAuthority(end < 0 ? Target[7..] : Target.Substring(7, end))) throw new HttpFramingException(400);
            path = end < 0 ? "/" : Target[(7 + end)..];
            if (path[0] == '?') path = "/";
        }
        int query = path.IndexOf('?');
        Path = query < 0 ? path : path[..query];
    }

    private static bool ValidToken(ReadOnlySpan<char> value)
    {
        foreach (char c in value) if (!IsToken(c)) return false;
        return true;
    }

    private static bool ValidHeaderValue(ReadOnlySpan<char> value)
    {
        foreach (char c in value) if ((c < ' ' && c != '\t') || c == 127) return false;
        return true;
    }

    private static bool ValidDecimal(ReadOnlySpan<char> value)
    {
        foreach (char c in value) if (!char.IsAsciiDigit(c)) return false;
        return true;
    }

    private static bool ContainsClose(ReadOnlySpan<char> value)
    {
        while (true)
        {
            int separator = value.IndexOf(',');
            ReadOnlySpan<char> token = separator < 0 ? value : value[..separator];
            if (token.Trim().Equals("close", StringComparison.OrdinalIgnoreCase)) return true;
            if (separator < 0) return false;
            value = value[(separator + 1)..];
        }
    }

    private static bool IsToken(char c) => char.IsAsciiLetterOrDigit(c) ||
        "!#$%&'*+-.^`|~".Contains(c);

    private static bool ValidAuthority(string value)
    {
        if (value.Length == 0 || value.Any(c => c <= ' ' || c >= 127 || ",%/@?#\\".Contains(c))) return false;
        int portStart = -1;
        if (value[0] == '[')
        {
            int bracket = value.IndexOf(']');
            if (bracket < 0 || !IPAddress.TryParse(value[1..bracket], out var ipv6) ||
                ipv6.AddressFamily != AddressFamily.InterNetworkV6) return false;
            if (bracket + 1 < value.Length)
            {
                if (value[bracket + 1] != ':') return false;
                portStart = bracket + 2;
            }
        }
        else
        {
            int colon = value.IndexOf(':');
            string name = colon < 0 ? value : value[..colon];
            if (name.Length == 0 || name.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('.' or '-' or '_')))
                return false;
            if (colon >= 0) portStart = colon + 1;
        }
        return portStart < 0 ||
            ushort.TryParse(value.AsSpan(portStart), NumberStyles.None, CultureInfo.InvariantCulture, out _);
    }

    private static string Reason(int status) => status switch
    {
        200 => "OK", 201 => "Created", 204 => "No Content", 205 => "Reset Content", 301 => "Moved Permanently",
        302 => "Found", 304 => "Not Modified", 307 => "Temporary Redirect",
        308 => "Permanent Redirect", 400 => "Bad Request", 401 => "Unauthorized",
        403 => "Forbidden", 404 => "Not Found", 405 => "Method Not Allowed",
        408 => "Request Timeout", 413 => "Content Too Large", 414 => "URI Too Long",
        417 => "Expectation Failed", 429 => "Too Many Requests",
        431 => "Request Header Fields Too Large", 500 => "Internal Server Error",
        502 => "Bad Gateway", 503 => "Service Unavailable", 504 => "Gateway Timeout",
        _ => "Response"
    };

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _transport.Disposed, 1) != 0) return;
        _transport.Socket.Dispose();
        CryptographicOperations.ZeroMemory(_transport.Input);
    }
}

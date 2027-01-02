using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Ores.Net.Runtime.Http;

/// <summary>The part of an admitted request that a proxy passes on.</summary>
/// <param name="Deadline">When the exchange ends, as <see cref="Environment.TickCount64"/>.</param>
internal sealed record InboundRequest(List<KeyValuePair<string, string>> Fields, ReadOnlyMemory<byte> Body,
    bool Chunked, bool Declared, long Deadline)
{
    internal bool HasBody => Chunked || Body.Length != 0;
    /// <summary>Some origin may have part of the body, so no other gets it.</summary>
    internal bool Sent { get; set; }

    /// <summary>An origin that does not answer fails this long before the
    /// exchange does, so that the actor can still answer and keeps running.</summary>
    internal long Within(long timeout)
    {
        long left = Deadline - Environment.TickCount64;
        return Math.Clamp(left - Math.Clamp(left / 10, 1, 250), 1, timeout);
    }
}

internal sealed partial class SourceHttpClientHost
{
    private const int MaxRequestHead = 8186, MaxForwardedHead = 16384;

    private static byte[] RequestHead(string method, string endpoint, string target,
        IReadOnlyList<KeyValuePair<string, string>> headers, InboundRequest? inbound)
    {
        int limit = inbound is null ? MaxRequestHead : MaxForwardedHead;
        var text = new StringBuilder(method).Append(' ').Append(target).Append(" HTTP/1.1\r\nHost: ").Append(endpoint).Append("\r\n");
        HashSet<string>? replaced = null;
        foreach (var (name, value) in headers)
        {
            if (name.Length == 0 || !name.All(Token) || value.AsSpan().ContainsAnyExceptInRange(' ', '~') ||
                (inbound is null ? TransportHeaders.Contains(name) : HopByHop.Owns(name)))
                throw GuestResults.Throw(Error("HttpError", "Invalid HTTP request header"));
            if (inbound is not null) (replaced ??= new(StringComparer.OrdinalIgnoreCase)).Add(name);
        }
        void Add(string name, string value)
        {
            if (name.Length + value.Length + text.Length > limit)
                throw GuestResults.Throw(Error("ResourceLimitError", "HTTP request headers exceed quota"));
            text.Append(name).Append(": ").Append(value).Append("\r\n");
        }
        if (inbound is not null)
        {
            HashSet<string>? named = HopByHop.Named(inbound.Fields);
            foreach (var (name, value) in inbound.Fields)
                if (!HopByHop.Owns(name) && named?.Contains(name) != true && replaced?.Contains(name) != true) Add(name, value);
            if (inbound.Chunked) Add("Transfer-Encoding", "chunked");
            else if (inbound.Declared) Add("Content-Length", inbound.Body.Length.ToString(CultureInfo.InvariantCulture));
        }
        foreach (var (name, value) in headers)
            if (inbound is null || value.Length != 0) Add(name, value);
        // An inbound value may have octets above 127, which this keeps.
        return Encoding.Latin1.GetBytes(text.Append("\r\n").ToString());
    }

    internal sealed partial class Lease
    {
        private bool _bodyless, _chunkTail;
        private long? _declared;

        private async Task ExchangeAsync(string method, byte[] head, InboundRequest? inbound)
        {
            Socket socket = _connection!.Socket;
            if (inbound is not { HasBody: true })
            {
                await _transfer.WriteAsync(socket, head);
                await ReadHeadersAsync(method);
                return;
            }
            inbound.Sent = true;
            var upload = new CarrierTransfer(_reactor);
            using var stopped = _stop.Token.UnsafeRegister(static transfer => ((CarrierTransfer)transfer!).Cancel(), upload);
            Task sending = SendAsync(upload, socket, head, inbound);
            if (sending.IsCompletedSuccessfully)
            {
                await ReadHeadersAsync(method);
                return;
            }
            // The origin may answer before it has read everything. That answer
            // is final, and the connection then has a request that nobody finished.
            Task answering = ReadHeadersAsync(method);
            if (await Task.WhenAny(sending, answering) == answering && !sending.IsCompleted) upload.Cancel();
            Exception? unsent = null;
            try { await sending; }
            catch (Exception error) when (error is IOException or OperationCanceledException) { unsent = error; }
            try { await answering; }
            catch (IOException) when (unsent is IOException) { throw unsent; }
            if (unsent is not null) _connectionClose = true;
        }

        private static async Task SendAsync(CarrierTransfer upload, Socket socket, byte[] head, InboundRequest inbound)
        {
            ReadOnlyMemory<byte> body = inbound.Body;
            byte[] prefix = inbound.Chunked && body.Length != 0
                ? Encoding.ASCII.GetBytes(body.Length.ToString("x", CultureInfo.InvariantCulture) + "\r\n") : [];
            byte[] suffix = !inbound.Chunked ? [] : body.Length != 0 ? "\r\n0\r\n\r\n"u8.ToArray() : "0\r\n\r\n"u8.ToArray();
            byte[] buffer = TransferBuffers.Rent();
            try
            {
                // One write for a small request, else one for the head and the first part.
                head.CopyTo(buffer, 0);
                prefix.CopyTo(buffer, head.Length);
                int used = head.Length + prefix.Length, first = Math.Min(body.Length, buffer.Length - used - suffix.Length);
                body[..first].CopyTo(buffer.AsMemory(used));
                used += first;
                if (first == body.Length) { suffix.CopyTo(buffer, used); used += suffix.Length; }
                await upload.WriteAsync(socket, buffer.AsMemory(0, used));
                if (first == body.Length) return;
                await upload.WriteAsync(socket, body[first..]);
                await upload.WriteAsync(socket, suffix);
            }
            finally { TransferBuffers.Return(buffer); }
        }

        /// <summary>Lets a host copy have the body. No guest read can follow.</summary>
        internal void ReserveForCopy()
        {
            ValidateOwner();
            if (Interlocked.Exchange(ref _reading, 1) != 0)
                throw GuestResults.Throw(Error("ResourceLimitError", "HTTP body already has an admitted read"));
            lock (_closeGate) _explicitClose ??= Task.CompletedTask;
        }

        /// <summary>Retires the connection, whoever owns the response.</summary>
        internal void Discard() => _host.QueueRetirement(this);

        /// <summary>Copies the body to the client with one buffer: it reads no more
        /// from the origin while a write to the client waits. The origin connection
        /// is free as soon as the last octet has been read from it.</summary>
        /// <param name="contentType">Null sends the origin's own fields.</param>
        /// <param name="commit">Runs right before the first octet goes to the client.</param>
        internal async Task RelayAsync(CarrierHttpConnection http, int status, string? contentType,
            Dictionary<string, string> own, long maximum, long deadline, CancellationToken exchange, Action commit)
        {
            const int prefix = 8, suffix = 7;
            await _operation.WaitAsync();
            byte[] buffer = TransferBuffers.Rent();
            try
            {
                if (_closed) throw new IOException("HTTP body is closed");
                using var stopped = exchange.UnsafeRegister(static transfer => ((CarrierTransfer)transfer!).Cancel(), _transfer);
                _transfer.Clock = TransferClock.Until(deadline);
                bool head = http.Method == "HEAD", silent = head || status is 204 or 205 or 304;
                long? length = status == 204 ? null : silent && status != 205 ? _declared : _bodyless || silent ? 0 : _declared;
                if (!silent && length > maximum) throw BodyLimit();
                bool chunked = !silent && length is null;
                int start = 0, end = http.WriteTransferHead(buffer, status, contentType, length, chunked, own,
                    contentType is null ? Fields : null);
                long total = 0;
                if (!silent && !_eof)
                {
                    int data = chunked ? end + prefix : end;
                    int count = await CopyAsync(buffer.AsMemory(data..^suffix));
                    total = count;
                    if (total > maximum) throw BodyLimit();
                    if (chunked && count != 0)
                    {
                        // The head moves up to the size line, which is only now known.
                        int line = SizeLine(buffer, data, count);
                        buffer.AsSpan(0, end).CopyTo(buffer.AsSpan(line - end));
                        (start, end) = (line - end, data + count);
                        "\r\n"u8.CopyTo(buffer.AsSpan(end));
                        end += 2;
                    }
                    else end += count;
                }
                bool done = silent || _eof;
                if (done) Finish();
                commit();
                http.CommitTransfer();
                await _transfer.WriteAsync(http.Socket, buffer.AsMemory(start..end));
                while (!done)
                {
                    int count = await CopyAsync(chunked ? buffer.AsMemory(prefix..^suffix) : buffer);
                    total += count;
                    if (total > maximum) throw BodyLimit();
                    (start, end) = chunked ? (prefix, prefix + count) : (0, count);
                    if (chunked && count != 0)
                    {
                        start = SizeLine(buffer, prefix, count);
                        "\r\n"u8.CopyTo(buffer.AsSpan(end));
                        end += 2;
                    }
                    if (done = _eof) Finish();
                    await _transfer.WriteAsync(http.Socket, buffer.AsMemory(start..end));
                }
                http.FinishTransfer();

                void Finish()
                {
                    Retire(allowReuse: true);
                    if (!chunked) return;
                    "0\r\n\r\n"u8.CopyTo(buffer.AsSpan(end));
                    end += 5;
                }
            }
            catch (Exception error) { throw Translate(error); }
            finally
            {
                TransferBuffers.Return(buffer);
                Retire(allowReuse: false);
                _operation.Release();
            }
        }

        // Writes the size of a chunk so that it ends at its data.
        private static int SizeLine(byte[] buffer, int data, int count)
        {
            Span<byte> digits = stackalloc byte[8];
            count.TryFormat(digits, out int length, "x", CultureInfo.InvariantCulture);
            int start = data - length - 2;
            digits[..length].CopyTo(buffer.AsSpan(start));
            "\r\n"u8.CopyTo(buffer.AsSpan(data - 2));
            return start;
        }

        /// <summary>Waits for body octets and returns what there is. 0 only at
        /// the end, and _eof as soon as the end is known.</summary>
        private async ValueTask<int> CopyAsync(Memory<byte> target)
        {
            int count = 0;
            bool asked = false;
            while (!_eof && count < target.Length)
            {
                if (_chunked && _remaining == 0)
                {
                    if (count != 0 && !ChunkReady()) break;
                    if (_chunkTail && await LineAsync(0) != "") throw new IOException("Malformed chunk delimiter");
                    _chunkTail = false;
                    await NextChunkAsync(int.MaxValue);
                    continue;
                }
                int room = target.Length - count, got;
                if (!_closeDelimited) room = (int)Math.Min(room, _remaining);
                if (_begin < _end)
                {
                    got = Math.Min(room, _end - _begin);
                    _input.AsSpan(_begin, got).CopyTo(target.Span[count..]);
                    _begin += got;
                }
                else
                {
                    // Once per call, and without waiting if there is something to deliver.
                    if (asked) break;
                    asked = true;
                    Memory<byte> rest = target.Slice(count, room);
                    if (count == 0) got = await _transfer.ReadAsync(_connection!.Socket, rest);
                    else if (!_transfer.TryRead(_connection!.Socket, rest.Span, out got)) break;
                    if (got == 0)
                    {
                        if (!_closeDelimited) throw new IOException("Truncated HTTP response body");
                        _eof = true;
                        break;
                    }
                }
                count += got;
                if (_closeDelimited) continue;
                _remaining -= got;
                if (_remaining != 0) continue;
                if (_chunked) _chunkTail = true; else _eof = true;
            }
            return count;
        }

        // Whether the next size line, or the whole end of the body, needs no more octets.
        private bool ChunkReady()
        {
            ReadOnlySpan<byte> next = _input.AsSpan(_begin, _end - _begin);
            if (_chunkTail)
            {
                if (!next.StartsWith("\r\n"u8)) return false;
                next = next[2..];
            }
            return next.Contains((byte)'\n') && (next[0] != '0' || next.StartsWith("0\r\n\r\n"u8));
        }
    }
}

/// <summary>Octets in both directions between a client and an origin, for CONNECT.</summary>
internal static class HttpTunnel
{
    internal static async Task ConnectAsync(SocketReadinessReactor reactor, Socket socket, int port, long deadline, CancellationToken cancellation)
    {
        if (reactor.BeginConnect(socket, new IPEndPoint(IPAddress.Loopback, port))) return;
        var transfer = new CarrierTransfer(reactor, TransferClock.Until(deadline));
        using var stopped = cancellation.UnsafeRegister(static waiting => ((CarrierTransfer)waiting!).Cancel(), transfer);
        await transfer.WaitAsync(socket, SelectMode.SelectWrite);
        if ((int)socket.GetSocketOption(SocketOptionLevel.Socket, SocketOptionName.Error)! != 0)
            throw new IOException("Tunnel destination refused the connection");
    }

    /// <summary>Returns when both ends have finished sending.</summary>
    internal static async Task RunAsync(SocketReadinessReactor reactor, CarrierHttpConnection client, Socket origin, int idle,
        CancellationToken cancellation)
    {
        TransferClock clock = TransferClock.Idle(idle);
        CarrierTransfer up = new(reactor, clock), down = new(reactor, clock);
        using var stopUp = cancellation.UnsafeRegister(static transfer => ((CarrierTransfer)transfer!).Cancel(), up);
        using var stopDown = cancellation.UnsafeRegister(static transfer => ((CarrierTransfer)transfer!).Cancel(), down);
        // Nothing may still wait on either socket when this returns.
        await down.WriteAsync(client.Socket, "HTTP/1.1 200 Connection Established\r\n\r\n"u8.ToArray());
        Exception? first = null;
        async Task Guard(Task direction)
        {
            try { await direction; }
            catch (Exception error) { first ??= error; up.Cancel(); down.Cancel(); }
        }
        await Task.WhenAll(Guard(PumpAsync(up, client.Socket, origin, client.TunnelPrefix)),
            Guard(PumpAsync(down, origin, client.Socket, default)));
        if (first is not null) throw first;
    }

    private static async Task PumpAsync(CarrierTransfer transfer, Socket from, Socket to, ReadOnlyMemory<byte> prefix)
    {
        await transfer.WriteAsync(to, prefix);
        while (true)
        {
            // A quiet tunnel has no buffer.
            await transfer.WaitAsync(from, SelectMode.SelectRead);
            byte[] buffer = TransferBuffers.Rent();
            try
            {
                while (transfer.TryRead(from, buffer, out int count))
                {
                    if (count == 0)
                    {
                        // The other direction goes on. A peer that is already gone needs no notice.
                        try { to.Shutdown(SocketShutdown.Send); }
                        catch (SocketException) { }
                        return;
                    }
                    transfer.Clock.Touch();
                    await transfer.WriteAsync(to, buffer.AsMemory(0, count));
                    if (count < buffer.Length) break;
                }
            }
            finally { TransferBuffers.Return(buffer); }
        }
    }
}

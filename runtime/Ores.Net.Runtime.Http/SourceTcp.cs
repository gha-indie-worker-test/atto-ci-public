using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;

namespace Ores.Net.Runtime.Http;

/// <summary>Owned source TCP capability transfer, exercised only by the
/// checked task admission path. No socket or descriptor crosses guest code.</summary>
public interface ISourceTcpMove
{
    void ValidateMove(long owner);
    void MoveTo(long owner, long destination);
    void RetireFailedMove(long owner);
}

/// <summary>Root-supervised TCP transport using the shared carrier reactor.</summary>
internal sealed class SourceTcpHost(SocketReadinessReactor reactor, HostContinuationScheduler scheduler,
    CancellationToken root) : IAsyncDisposable
{
    private readonly object _gate = new();
    private readonly HashSet<SourceNioListener> _listeners = [];
    private readonly HashSet<SourceTcpSocket> _connections = [];
    private readonly List<Task> _operations = [];
    private readonly SemaphoreSlim _slots = new(128, 128);
    private bool _closed;

    internal SocketReadinessReactor Reactor { get; } = reactor;
    internal CancellationToken Root { get; } = root;
    internal long CurrentOwner => SourceHttpEnvironment.CurrentTcpOwner(this);
    internal static Exception Failure(string kind, string message) => GuestResults.Throw(new GuestError(kind, message));

    internal Task<T> Run<T>(Func<Task<T>> operation)
    {
        lock (_gate)
        {
            if (_closed) throw new OperationCanceledException(Root);
            _operations.RemoveAll(task => task.IsCompleted);
            Task<T> task = Task.Factory.StartNew(operation, CancellationToken.None,
                TaskCreationOptions.DenyChildAttach, scheduler).Unwrap();
            _operations.Add(task);
            return task;
        }
    }

    internal Task Run(Func<Task> operation)
    {
        lock (_gate)
        {
            if (_closed) throw new OperationCanceledException(Root);
            _operations.RemoveAll(task => task.IsCompleted);
            Task task = scheduler.Run(operation);
            _operations.Add(task);
            return task;
        }
    }

    internal Task<SourceNioListener> Listen(string host, long port, CancellationToken cancellation)
    {
        long owner = CurrentOwner;
        SourceProcessLaunch.AuthorizeListen(host, port, required: true);
        if (host != "127.0.0.1" || port is < 0 or > 65535)
            throw Failure("PermissionError", "TCP listener requires a granted numeric loopback endpoint");
        return Run(() =>
        {
            cancellation.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (_closed || _listeners.Count >= 8)
                    throw Failure("ResourceLimitError", "TCP listener quota exceeded");
                var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
                    { Blocking = false, NoDelay = true };
                try
                {
                    socket.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                    socket.Bind(new IPEndPoint(IPAddress.Loopback, (int)port));
                    socket.Listen(128);
                    var listener = new SourceNioListener(this, socket, owner);
                    _listeners.Add(listener);
                    return Task.FromResult(listener);
                }
                catch (SocketException error)
                { socket.Dispose(); throw Failure("NetworkError", error.Message); }
                catch { socket.Dispose(); throw; }
            }
        });
    }

    internal async Task<SourceNioConnection> AcceptAsync(Socket listener, long owner, CancellationToken cancellation)
    {
        await _slots.WaitAsync(cancellation);
        Socket? socket = null;
        try
        {
            while (true)
            {
                cancellation.ThrowIfCancellationRequested();
                var completion = new TaskCompletionSource<(SocketReadiness State, Socket? Socket)>(
                    TaskCreationOptions.RunContinuationsAsynchronously);
                var watch = Reactor.TryAccept(listener, Timeout.InfiniteTimeSpan,
                    (state, accepted) => completion.TrySetResult((state, accepted))) ??
                    throw Failure("ResourceLimitError", "TCP accept registration quota exhausted");
                using var registration = cancellation.Register(() => Reactor.Cancel(watch));
                var result = await completion.Task;
                socket = result.Socket;
                cancellation.ThrowIfCancellationRequested();
                if (result.State == SocketReadiness.Retry) continue;
                if (result.State != SocketReadiness.Ready || socket is null)
                    throw Failure("NetworkError", "TCP accept failed");
                socket.NoDelay = true;
                lock (_gate)
                {
                    if (_closed) throw new OperationCanceledException(Root);
                    var state = new SourceTcpSocket(this, socket, owner);
                    _connections.Add(state);
                    return new SourceNioConnection(state);
                }
            }
        }
        catch
        {
            socket?.Dispose();
            _slots.Release();
            throw;
        }
    }

    internal void Retire(SourceTcpSocket socket)
    {
        lock (_gate)
            if (_connections.Remove(socket)) _slots.Release();
    }

    internal void Retire(SourceNioListener listener)
    {
        lock (_gate) _listeners.Remove(listener);
    }

    internal async Task RetireOwnerAsync(long owner)
    {
        SourceTcpSocket[] connections;
        SourceNioListener[] listeners;
        lock (_gate) { connections = _connections.ToArray(); listeners = _listeners.ToArray(); }
        foreach (var listener in listeners)
            if (listener.Owner == owner) await listener.RetireAsync();
        foreach (var connection in connections)
            await connection.RetireOwnerAsync(owner);
    }

    public async ValueTask DisposeAsync()
    {
        Task[] pending;
        lock (_gate) { _closed = true; pending = _operations.ToArray(); }
        foreach (Task task in pending)
        {
            try { await task; }
            catch (OperationCanceledException) when (Root.IsCancellationRequested) { }
            catch (GuestThrowSignal) { }
        }
        SourceTcpSocket[] connections;
        SourceNioListener[] listeners;
        lock (_gate) { connections = _connections.ToArray(); listeners = _listeners.ToArray(); }
        foreach (var listener in listeners) listener.RetireNow();
        foreach (var connection in connections) connection.RetireNow();
        lock (_gate) _operations.Clear();
        _slots.Dispose();
    }
}

public sealed class SourceNioListener
{
    private readonly SourceTcpHost _host;
    private readonly Socket _listener;
    private readonly CancellationTokenSource _stop;
    private readonly object _gate = new();
    private Task<SourceNioConnection>? _pending;
    private Task? _retirement;
    private bool _closed;
    internal long Owner { get; }

    internal SourceNioListener(SourceTcpHost host, Socket socket, long owner)
    {
        _host = host; _listener = socket; Owner = owner;
        _stop = CancellationTokenSource.CreateLinkedTokenSource(host.Root);
    }

    private void ValidateOwner()
    {
        if (_host.CurrentOwner != Owner)
            throw SourceTcpHost.Failure("PermissionError", "TCP listener belongs to another logical task");
    }
    public Task<long> LocalPortAsync()
    {
        ValidateOwner();
        lock (_gate)
        {
            if (_closed) throw SourceTcpHost.Failure("ResourceClosedError", "TCP listener is closed");
            return Task.FromResult((long)((IPEndPoint)_listener.LocalEndPoint!).Port);
        }
    }
    public Task<SourceNioConnection> AcceptAsync()
    {
        ValidateOwner();
        CancellationToken caller = SourceHttpEnvironment.CurrentSourceCancellation();
        lock (_gate)
        {
            if (_closed) throw SourceTcpHost.Failure("ResourceClosedError", "TCP listener is closed");
            if (_pending is { IsCompleted: false }) throw SourceTcpHost.Failure("ResourceLimitError", "TCP accept already pending");
            return _pending = _host.Run(async () =>
            {
                using var cancellation = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token, caller);
                return await _host.AcceptAsync(_listener, Owner, cancellation.Token);
            });
        }
    }
    public Task CloseAsync() { ValidateOwner(); return RetireAsync(); }

    internal Task RetireAsync()
    {
        lock (_gate)
        {
            if (_retirement is not null) return _retirement;
            if (_closed) return Task.CompletedTask;
            _closed = true;
            _stop.Cancel();
            Task pending = _pending ?? Task.CompletedTask;
            return _retirement = _host.Run(async () =>
            {
                try { await pending; }
                catch (OperationCanceledException) { }
                catch (GuestThrowSignal) { }
                RetireNow();
            });
        }
    }

    internal void RetireNow()
    {
        lock (_gate)
        {
            _closed = true;
            _listener.Dispose();
            _stop.Dispose();
            _host.Retire(this);
        }
    }
}

internal enum TcpDirection { Both, Read, Write }

internal sealed class SourceTcpSocket
{
    private readonly SourceTcpHost _host;
    private readonly Socket _socket;
    private readonly object _gate = new();
    private readonly CancellationTokenSource _readStop, _writeStop;
    private long _readOwner, _writeOwner;
    private bool _split, _readClosed, _writeClosed, _readRetired, _writeRetired, _retired;
    private Task? _pendingRead, _pendingWrite, _closeRead, _closeWrite;

    internal SourceTcpSocket(SourceTcpHost host, Socket socket, long owner)
    {
        _host = host; _socket = socket; _readOwner = _writeOwner = owner;
        _readStop = CancellationTokenSource.CreateLinkedTokenSource(host.Root);
        _writeStop = CancellationTokenSource.CreateLinkedTokenSource(host.Root);
    }

    private void Validate(TcpDirection direction, long owner, bool allowClosed = false)
    {
        if (direction == TcpDirection.Both && _split || direction != TcpDirection.Both && !_split ||
            direction != TcpDirection.Write && _readOwner != owner ||
            direction != TcpDirection.Read && _writeOwner != owner)
            throw SourceTcpHost.Failure("PermissionError", "TCP direction is not owned by the current task");
        if (!allowClosed && (direction != TcpDirection.Write && _readClosed ||
            direction != TcpDirection.Read && _writeClosed))
            throw SourceTcpHost.Failure("ResourceClosedError", "TCP direction was closed");
    }

    internal void ValidateMove(TcpDirection direction, long owner)
    {
        lock (_gate)
        {
            Validate(direction, owner);
            if (direction != TcpDirection.Write && _pendingRead is { IsCompleted: false } ||
                direction != TcpDirection.Read && _pendingWrite is { IsCompleted: false })
                throw SourceTcpHost.Failure("ResourceLimitError", "TCP capability has a pending operation");
        }
    }

    internal void ValidateTransfer(TcpDirection direction, long owner)
    {
        if (_host.CurrentOwner != owner)
            throw SourceTcpHost.Failure("PermissionError", "TCP capability belongs to another root or task");
        ValidateMove(direction, owner);
    }

    internal void MoveTo(TcpDirection direction, long owner, long destination)
    {
        lock (_gate)
        {
            ValidateMove(direction, owner);
            if (direction != TcpDirection.Write) _readOwner = destination;
            if (direction != TcpDirection.Read) _writeOwner = destination;
        }
    }

    internal SourceNioSplit Split()
    {
        lock (_gate)
        {
            ValidateMove(TcpDirection.Both, _host.CurrentOwner);
            _split = true;
            return new SourceNioSplit(new SourceNioReader(this), new SourceNioWriter(this));
        }
    }

    internal Task<SourceBytes> Read(TcpDirection direction, long maximum)
    {
        long owner = _host.CurrentOwner;
        CancellationToken caller = SourceHttpEnvironment.CurrentSourceCancellation();
        lock (_gate)
        {
            // A full connection can read after its peer's write direction EOF.
            Validate(direction, owner);
            if (maximum is < 1 or > SourceBytes.MaxLength)
                throw SourceTcpHost.Failure("ResourceLimitError", "TCP read size exceeds quota");
            if (_pendingRead is { IsCompleted: false })
                throw SourceTcpHost.Failure("ResourceLimitError", "TCP direction already has a pending read");
            Task<SourceBytes> task = _host.Run(async () =>
            {
                using var cancellation = CancellationTokenSource.CreateLinkedTokenSource(_readStop.Token, caller);
                byte[] buffer = new byte[(int)Math.Min(maximum, 65536)];
                try
                {
                    int count = await TransferAsync(buffer, false, cancellation.Token);
                    if (count == buffer.Length) return SourceBytes.FromOwned(buffer);
                    byte[] exact = buffer.AsSpan(0, count).ToArray();
                    CryptographicOperations.ZeroMemory(buffer);
                    return SourceBytes.FromOwned(exact);
                }
                catch { CryptographicOperations.ZeroMemory(buffer); throw; }
            });
            _pendingRead = task;
            return task;
        }
    }

    internal Task Write(TcpDirection direction, SourceBytes data)
    {
        long owner = _host.CurrentOwner;
        CancellationToken caller = SourceHttpEnvironment.CurrentSourceCancellation();
        lock (_gate)
        {
            Validate(direction, owner);
            if (_pendingWrite is { IsCompleted: false })
                throw SourceTcpHost.Failure("ResourceLimitError", "TCP direction already has a pending write");
            byte[] buffer = data.TakeBuffer();
            try
            {
                return _pendingWrite = _host.Run(async () =>
                {
                    using var cancellation = CancellationTokenSource.CreateLinkedTokenSource(_writeStop.Token, caller);
                    try
                    {
                        int offset = 0;
                        while (offset < buffer.Length)
                        {
                            int count = await TransferAsync(buffer.AsMemory(offset, Math.Min(65536, buffer.Length - offset)),
                                true, cancellation.Token);
                            if (count == 0) throw SourceTcpHost.Failure("NetworkError", "TCP write made no progress");
                            offset += count;
                        }
                    }
                    finally { CryptographicOperations.ZeroMemory(buffer); }
                });
            }
            catch { CryptographicOperations.ZeroMemory(buffer); throw; }
        }
    }

    private async Task<int> TransferAsync(Memory<byte> bytes, bool write, CancellationToken cancellation)
    {
        while (true)
        {
            cancellation.ThrowIfCancellationRequested();
            var completion = new TaskCompletionSource<(SocketReadiness State, int Count)>(
                TaskCreationOptions.RunContinuationsAsynchronously);
            void Publish(SocketReadiness state, int count) => completion.TrySetResult((state, count));
            var watch = write
                ? _host.Reactor.TryWrite(_socket, bytes, Timeout.InfiniteTimeSpan, Publish)
                : _host.Reactor.TryRead(_socket, bytes, Timeout.InfiniteTimeSpan, Publish);
            if (watch is null) throw SourceTcpHost.Failure("ResourceLimitError", "TCP readiness admission exhausted");
            using var registration = cancellation.Register(() => _host.Reactor.Cancel(watch));
            var result = await completion.Task;
            cancellation.ThrowIfCancellationRequested();
            if (result.State == SocketReadiness.Ready) return result.Count;
            if (result.State != SocketReadiness.Retry) throw SourceTcpHost.Failure("NetworkError", "TCP socket operation failed");
        }
    }

    internal Task Close(TcpDirection direction)
    {
        lock (_gate)
        {
            Validate(direction, _host.CurrentOwner, allowClosed: true);
            return CloseDirections(direction);
        }
    }

    private Task CloseDirections(TcpDirection direction)
    {
        Task read = Task.CompletedTask, write = Task.CompletedTask;
        if (direction != TcpDirection.Write)
        {
            if (_closeRead is null)
            {
                _readClosed = true;
                _readStop.Cancel();
                _closeRead = _host.Run(() => CloseOneAsync(true, _pendingRead));
            }
            read = _closeRead;
        }
        if (direction != TcpDirection.Read)
        {
            if (_closeWrite is null)
            {
                _writeClosed = true;
                _writeStop.Cancel();
                _closeWrite = _host.Run(() => CloseOneAsync(false, _pendingWrite));
            }
            write = _closeWrite;
        }
        return Task.WhenAll(read, write);
    }

    private async Task CloseOneAsync(bool read, Task? pending)
    {
        if (pending is not null)
        {
            try { await pending; }
            catch (OperationCanceledException) { }
            catch (GuestThrowSignal) { }
        }
        lock (_gate)
        {
            try { _socket.Shutdown(read ? SocketShutdown.Receive : SocketShutdown.Send); }
            catch (SocketException) { }
            catch (ObjectDisposedException) { }
            if (read) _readRetired = true; else _writeRetired = true;
            if (_readRetired && _writeRetired) RetireNow();
        }
    }

    internal void RetireFailedMove(TcpDirection direction, long owner)
    {
        lock (_gate)
        {
            Validate(direction, owner, allowClosed: true);
            _ = CloseDirections(direction);
        }
    }

    internal Task RetireOwnerAsync(long owner)
    {
        lock (_gate)
        {
            if (_retired) return Task.CompletedTask;
            bool read = _readOwner == owner, write = _writeOwner == owner;
            if (read && write) return CloseDirections(TcpDirection.Both);
            if (read) return CloseDirections(TcpDirection.Read);
            if (write) return CloseDirections(TcpDirection.Write);
            return Task.CompletedTask;
        }
    }

    internal void RetireNow()
    {
        lock (_gate)
        {
            if (_retired) return;
            _retired = _readClosed = _writeClosed = _readRetired = _writeRetired = true;
            _socket.Dispose();
            _readStop.Dispose(); _writeStop.Dispose();
            _host.Retire(this);
        }
    }
}

public sealed class SourceNioConnection : ISourceTcpMove
{
    private readonly SourceTcpSocket _socket;
    internal SourceNioConnection(SourceTcpSocket socket) => _socket = socket;
    public Task<SourceBytes> ReadOwnedBytesAsync(long maximum) => _socket.Read(TcpDirection.Both, maximum);
    public Task WriteOwnedBytesAsync(SourceBytes data) => _socket.Write(TcpDirection.Both, data);
    public SourceNioSplit Split() => _socket.Split();
    public Task CloseAsync() => _socket.Close(TcpDirection.Both);
    void ISourceTcpMove.ValidateMove(long owner) => _socket.ValidateTransfer(TcpDirection.Both, owner);
    void ISourceTcpMove.MoveTo(long owner, long destination) => _socket.MoveTo(TcpDirection.Both, owner, destination);
    void ISourceTcpMove.RetireFailedMove(long owner) => _socket.RetireFailedMove(TcpDirection.Both, owner);
}

public sealed class SourceNioReader : ISourceTcpMove
{
    private readonly SourceTcpSocket _socket;
    internal SourceNioReader(SourceTcpSocket socket) => _socket = socket;
    public Task<SourceBytes> ReadOwnedBytesAsync(long maximum) => _socket.Read(TcpDirection.Read, maximum);
    public Task CloseAsync() => _socket.Close(TcpDirection.Read);
    void ISourceTcpMove.ValidateMove(long owner) => _socket.ValidateTransfer(TcpDirection.Read, owner);
    void ISourceTcpMove.MoveTo(long owner, long destination) => _socket.MoveTo(TcpDirection.Read, owner, destination);
    void ISourceTcpMove.RetireFailedMove(long owner) => _socket.RetireFailedMove(TcpDirection.Read, owner);
}

public sealed class SourceNioWriter : ISourceTcpMove
{
    private readonly SourceTcpSocket _socket;
    internal SourceNioWriter(SourceTcpSocket socket) => _socket = socket;
    public Task WriteOwnedBytesAsync(SourceBytes data) => _socket.Write(TcpDirection.Write, data);
    public Task CloseAsync() => _socket.Close(TcpDirection.Write);
    void ISourceTcpMove.ValidateMove(long owner) => _socket.ValidateTransfer(TcpDirection.Write, owner);
    void ISourceTcpMove.MoveTo(long owner, long destination) => _socket.MoveTo(TcpDirection.Write, owner, destination);
    void ISourceTcpMove.RetireFailedMove(long owner) => _socket.RetireFailedMove(TcpDirection.Write, owner);
}

public sealed class SourceNioSplit
{
    private SourceNioReader? _reader;
    private SourceNioWriter? _writer;

    internal SourceNioSplit(SourceNioReader reader, SourceNioWriter writer)
    { _reader = reader; _writer = writer; }
    public SourceNioReader TakeReader() => Interlocked.Exchange(ref _reader, null) ??
        throw SourceTcpHost.Failure("ResourceClosedError", "TCP reader already extracted");
    public SourceNioWriter TakeWriter() => Interlocked.Exchange(ref _writer, null) ??
        throw SourceTcpHost.Failure("ResourceClosedError", "TCP writer already extracted");
}

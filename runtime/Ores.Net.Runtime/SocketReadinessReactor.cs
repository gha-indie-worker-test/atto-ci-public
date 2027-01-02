using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Microsoft.Win32.SafeHandles;

namespace Ores.Net.Runtime;

public enum SocketReadiness
{
    Ready,
    Retry,
    TimedOut,
    Cancelled,
    Closed,
    Failed
}

/// <summary>
/// Bounded host-owned socket readiness service for ActorDispatchDomains.
/// The shared carrier holding the poll lease observes readiness and calls
/// trusted completion publishers. A publisher must enqueue the ordinary
/// scheduler continuation; it must not execute a guest turn inline.
/// </summary>
public sealed class SocketReadinessReactor : SharedReactorPool.IReactor, IDisposable
{
    private const int MaxPerPoll = 64;
    private const int MaxPollMicroseconds = 10_000;
    private readonly object _gate = new();
    private readonly Socket _wakeReader;
    private readonly Socket _wakeWriter;
    private readonly int _capacity;
    private readonly Dictionary<Interest, Watch> _active = new();
    // Null where only Select is available.
    private readonly LinuxSocketInterest? _kernel;
    // No watch ends before this, although the one that set it may be gone.
    private long _earliest = long.MaxValue;
    private readonly HashSet<Watch> _timers = [];
    private readonly Dictionary<PosixProcessDescriptor, Watch> _processDescriptors = [];
    private readonly Queue<(Watch Watch, SocketReadiness Outcome)> _ready = new();
    // Scratch belongs exclusively to the carrier holding _polling. Retain
    // capacity across readiness polls, but never retain a Watch or Socket
    // reference beyond that poll (including failed or cancelled polls).
    private readonly List<Watch> _pollSnapshot = [];
    private readonly List<Watch> _pollProcessWatches = [];
    private readonly List<Socket> _pollReads = [];
    private readonly List<Socket> _pollWrites = [];
    private readonly List<Socket> _pollErrors = [];
    private readonly HashSet<Socket> _readable = [];
    private readonly HashSet<Socket> _writable = [];
    private readonly HashSet<Socket> _failed = [];
    private readonly Dictionary<Watch, SocketReadiness> _processReadiness = [];
    private int _delivering;
    private int _polling;
    // One pending notification is enough to interrupt a readiness snapshot.
    // The consumer—not the UDP drain—acknowledges it at the next snapshot.
    private int _wakePending;
    // 1 from before a waiting poll reads the latch until its Select returns.
    private int _parked;
    private bool _closed;
    private bool _disposed;
    private Exception? _failure;

    private readonly struct Interest(Socket socket, SelectMode direction) : IEquatable<Interest>
    {
        private readonly Socket _socket = socket;
        private readonly SelectMode _direction = direction;
        public bool Equals(Interest other) => ReferenceEquals(_socket, other._socket) && _direction == other._direction;
        public override bool Equals(object? other) => other is Interest interest && Equals(interest);
        public override int GetHashCode() =>
            System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(_socket) * 2 + (_direction == SelectMode.SelectRead ? 0 : 1);
    }

    public sealed class Watch
    {
        internal LinuxSocketInterest.Entry? Interest;
        internal readonly Socket? Socket;
        internal readonly PosixProcessDescriptor? ProcessDescriptor;
        internal readonly SelectMode Direction;
        internal readonly long Deadline;
        internal readonly Action<SocketReadiness> Publish;

        internal Watch(Socket? socket, SelectMode direction, long deadline,
            Action<SocketReadiness> publish, PosixProcessDescriptor? descriptor = null)
        {
            Socket = socket;
            ProcessDescriptor = descriptor;
            Direction = direction;
            Deadline = deadline;
            Publish = publish;
        }
    }

    public SocketReadinessReactor(int capacity = 1024)
    {
        if (capacity < 1 || capacity > 65_536)
            throw new ArgumentOutOfRangeException(nameof(capacity));
        _capacity = capacity;
        _first = this;
        // A private loopback wake channel interrupts Select from any submitting
        // thread. Both ends are nonblocking and owned by this reactor only.
        _wakeReader = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        try
        {
            _wakeReader.Bind(new IPEndPoint(IPAddress.Loopback, 0));
            _wakeReader.Blocking = false;
            _wakeWriter = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
            try
            {
                _wakeWriter.Blocking = false;
                _wakeWriter.Connect(_wakeReader.LocalEndPoint!);
            }
            catch { _wakeWriter.Dispose(); throw; }
        }
        catch { _wakeReader.Dispose(); throw; }
        _kernel = LinuxSocketInterest.TryCreate(_wakeReader);
    }

    // ---- One reactor for each carrier. ----

    // A pool with several carriers gives each one a member of its own, so that
    // they share neither this gate nor one poll. This reactor is the first
    // member, and it stands for all of them: it closes and fails with them.
    private SocketReadinessReactor _first = null!;
    private SocketReadinessReactor?[] _members = [];

    /// <summary>The member that carrier <paramref name="lane"/> polls.</summary>
    internal SocketReadinessReactor Member(int lane)
    {
        if (lane == 0) return this;
        lock (_gate)
        {
            if (_disposed) throw new ObjectDisposedException(nameof(SocketReadinessReactor));
            if (_members.Length <= lane) Array.Resize(ref _members, lane + 1);
            return _members[lane] ??= new SocketReadinessReactor(_capacity) { _first = this, _closed = _closed };
        }
    }

    internal bool IsMemberOf(SharedReactorPool.IReactor? reactor) =>
        reactor is SocketReadinessReactor other && ReferenceEquals(other._first, _first);

    /// <summary>The member of the calling carrier. A wait registered there needs
    /// no wake, and its continuation stays on this carrier.</summary>
    internal SocketReadinessReactor Local =>
        ActorDispatchDomains.CurrentReactor is { } current && current.IsMemberOf(this) ? current : this;

    private SocketReadinessReactor[] OtherMembers()
    {
        lock (_gate) return [.. _members.OfType<SocketReadinessReactor>()];
    }

    public int PendingCount
    {
        get
        {
            int own;
            lock (_gate) own = _active.Count + _timers.Count + _processDescriptors.Count + _ready.Count + _delivering;
            return own + OtherMembers().Sum(member => member.PendingCount);
        }
    }

    public Exception? Failure
    {
        get
        {
            lock (_gate) if (_failure is not null) return _failure;
            return OtherMembers().Select(member => member.Failure).FirstOrDefault(failure => failure is not null);
        }
    }

    public Watch? TryWatch(Socket socket, SelectMode direction, TimeSpan timeout,
        Action<SocketReadiness> publish)
    {
        ArgumentNullException.ThrowIfNull(socket);
        ArgumentNullException.ThrowIfNull(publish);
        if (direction is not (SelectMode.SelectRead or SelectMode.SelectWrite))
            throw new ArgumentOutOfRangeException(nameof(direction));
        if (timeout < TimeSpan.Zero && timeout != Timeout.InfiniteTimeSpan)
            throw new ArgumentOutOfRangeException(nameof(timeout));
        if (socket.Blocking)
            throw new ArgumentException("readiness requires a nonblocking socket", nameof(socket));
        long expiry = timeout == Timeout.InfiniteTimeSpan ? long.MaxValue :
            checked(Stopwatch.GetTimestamp() + checked((long)(timeout.TotalSeconds * Stopwatch.Frequency)));
        Watch watch;
        lock (_gate)
        {
            if (_closed || _failure is not null ||
                    _active.Count + _timers.Count + _processDescriptors.Count + _ready.Count + _delivering >= _capacity ||
                    _active.ContainsKey(new(socket, direction))) return null;
            watch = new Watch(socket, direction, expiry, publish);
            _active.Add(new(socket, direction), watch);
            _earliest = Math.Min(_earliest, expiry);
            if (_kernel is not null && !_kernel.TryArm(watch)) CompleteLocked(watch, SocketReadiness.Closed);
        }
        WakeOthers();
        return watch;
    }

    /// <summary>Admit a one-shot monotonic timer on the same poll lease
    /// as socket readiness. Expiry publishes Ready. TimedOut is reserved
    /// for socket watches whose readiness deadline elapsed.
    /// The publisher may enqueue an authenticated
    /// continuation token, but never execute guest code inline.</summary>
    public Watch? TryTimer(TimeSpan delay, Action<SocketReadiness> publish)
    {
        ArgumentNullException.ThrowIfNull(publish);
        if (delay < TimeSpan.Zero)
            throw new ArgumentOutOfRangeException(nameof(delay));
        long expiry = checked(Stopwatch.GetTimestamp() +
            checked((long)(delay.TotalSeconds * Stopwatch.Frequency)));
        Watch watch;
        lock (_gate)
        {
            if (_closed || _failure is not null ||
                    _active.Count + _timers.Count + _processDescriptors.Count + _ready.Count + _delivering >= _capacity)
                return null;
            watch = new Watch(null, SelectMode.SelectRead, expiry, publish);
            _timers.Add(watch);
            _earliest = Math.Min(_earliest, expiry);
        }
        WakeOthers();
        return watch;
    }

    /// <summary>Begin an explicitly nonblocking numeric TCP connect; publish
    /// the terminal socket error on the carrier readiness service.</summary>
    internal bool BeginConnect(Socket socket, System.Net.IPEndPoint endpoint)
    {
        if (socket.Blocking) throw new InvalidOperationException("Connect requires a nonblocking socket");
        try { socket.Connect(endpoint); return true; }
        catch (SocketException error) when (error.SocketErrorCode is SocketError.WouldBlock or
            SocketError.InProgress or SocketError.AlreadyInProgress) { return false; }
    }

    /// <summary>Admit one bounded nonblocking accept. The accepted socket
    /// transfers to the trusted publisher after the carrier clears readiness.</summary>
    public Watch? TryAccept(Socket listener, TimeSpan timeout,
        Action<SocketReadiness, Socket?> publish)
    {
        ArgumentNullException.ThrowIfNull(publish);
        return TryWatch(listener, SelectMode.SelectRead, timeout, outcome =>
        {
            if (outcome != SocketReadiness.Ready) { publish(outcome, null); return; }
            Socket? accepted = null;
            try
            {
                accepted = AcceptReady(listener);
                accepted.Blocking = false;
            }
            catch (SocketException failure)
            {
                accepted?.Dispose();
                publish(Disposition(failure.SocketErrorCode), null);
                return;
            }
            catch (ObjectDisposedException) { accepted?.Dispose(); publish(SocketReadiness.Closed, null); return; }
            try { publish(SocketReadiness.Ready, accepted); }
            catch { accepted.Dispose(); throw; }
        });
    }

    /// <summary>One bounded read turn. Ready with zero bytes denotes TCP EOF;
    /// Retry means the advisory readiness was lost. The trusted caller retains
    /// the destination buffer until the terminal publisher returns.</summary>
    public Watch? TryRead(Socket socket, Memory<byte> destination, TimeSpan timeout,
        Action<SocketReadiness, int> publish)
    {
        ArgumentNullException.ThrowIfNull(publish);
        ValidateDataLength(destination.Length);
        return TryWatch(socket, SelectMode.SelectRead, timeout, outcome =>
            TransferReady(outcome, () =>
            {
                int count = ReceiveReady(socket, destination.Span, out SocketError error);
                return (count, error);
            }, publish));
    }

    /// <summary>One bounded write turn. The callback reports the exact partial
    /// write count; a continuation may re-register the unwritten suffix.</summary>
    public Watch? TryWrite(Socket socket, ReadOnlyMemory<byte> source, TimeSpan timeout,
        Action<SocketReadiness, int> publish)
    {
        ArgumentNullException.ThrowIfNull(publish);
        ValidateDataLength(source.Length);
        return TryWatch(socket, SelectMode.SelectWrite, timeout, outcome =>
            TransferReady(outcome, () =>
            {
                int count = SendReady(socket, source.Span, out SocketError error);
                return (count, error);
            }, publish));
    }

    /// <summary>One immediate bounded nonblocking write from the authorized
    /// host continuation carrier. A retry leaves the caller's buffer and
    /// registration ownership intact for the ordinary readiness path.</summary>
    internal SocketReadiness TryWriteOnCarrier(Socket socket, ReadOnlySpan<byte> source, out int count)
    {
        count = 0;
        ValidateDataLength(source.Length);
        if (TaskScheduler.Current is not HostContinuationScheduler scheduler ||
            !IsMemberOf(scheduler.Reactor))
            return SocketReadiness.Retry;
        if (ImmediateState(socket, SelectMode.SelectWrite) is { } refused) return refused;
        try
        {
            int written = SendReady(socket, source, out SocketError error);
            SocketReadiness disposition = Disposition(error);
            if (disposition == SocketReadiness.Ready) count = written;
            return disposition;
        }
        catch (ObjectDisposedException) { return SocketReadiness.Closed; }
        catch (SocketException error) { return Disposition(error.SocketErrorCode); }
    }

    /// <summary>The read counterpart of <see cref="TryWriteOnCarrier"/>. Ready
    /// with zero bytes denotes TCP EOF. A caller off its carrier is a host bug:
    /// waiting for readiness would never help it.</summary>
    internal SocketReadiness TryReadOnCarrier(Socket socket, Span<byte> destination, out int count)
    {
        count = 0;
        ValidateDataLength(destination.Length);
        if (TaskScheduler.Current is not HostContinuationScheduler scheduler ||
            !IsMemberOf(scheduler.Reactor))
            throw new InvalidOperationException("Socket read requires its owning host carrier");
        if (ImmediateState(socket, SelectMode.SelectRead) is { } refused) return refused;
        try
        {
            int read = ReceiveReady(socket, destination, out SocketError error);
            SocketReadiness disposition = Disposition(error);
            if (disposition == SocketReadiness.Ready) count = read;
            return disposition;
        }
        catch (ObjectDisposedException) { return SocketReadiness.Closed; }
        catch (SocketException error) { return Disposition(error.SocketErrorCode); }
    }

    // The transfer itself runs outside the gate: one direction of a socket has
    // one owner, and a copy of 64 KiB must not stop every other carrier.
    private SocketReadiness? ImmediateState(Socket socket, SelectMode direction)
    {
        lock (_gate)
        {
            if (_closed) return SocketReadiness.Closed;
            if (_failure is not null) return SocketReadiness.Failed;
            if (_active.ContainsKey(new(socket, direction)))
                throw new InvalidOperationException("Socket direction already has a readiness owner");
            return null;
        }
    }

    // The descriptor owner retains the buffer and mode until its one-shot
    // registration retires. Polling occurs on the same carrier reactor
    // lease as the socket and timer snapshots.
    internal Watch? TryWriteOutput(PosixProcessDescriptor output, ReadOnlyMemory<byte> source,
        Action<SocketReadiness, int> publish)
    {
        ArgumentNullException.ThrowIfNull(output);
        ArgumentNullException.ThrowIfNull(publish);
        ValidateDataLength(source.Length);
        if (output.Direction != SelectMode.SelectWrite)
            throw new ArgumentException("Process descriptor is not writable", nameof(output));
        return TryWatchProcess(output, () => output.WriteReady(source.Span), publish);
    }

    internal Watch? TryReadInput(PosixProcessDescriptor input, Memory<byte> destination,
        Action<SocketReadiness, int> publish)
    {
        ArgumentNullException.ThrowIfNull(input);
        ArgumentNullException.ThrowIfNull(publish);
        ValidateDataLength(destination.Length);
        if (input.Direction != SelectMode.SelectRead)
            throw new ArgumentException("Process descriptor is not readable", nameof(input));
        return TryWatchProcess(input, () => input.ReadReady(destination.Span), publish);
    }

    // A regular-file cursor has immediate readiness under POSIX. Admit a
    // bounded positioned transfer on the same poll lease and publish only
    // the trusted completion. The caller retains the file and destination
    // until retirement; no separate file service thread is introduced.
    internal Watch? TryReadFileAt(SafeFileHandle file, Memory<byte> destination, long offset,
        Action<SocketReadiness, int> publish)
    {
        ArgumentNullException.ThrowIfNull(file);
        ArgumentNullException.ThrowIfNull(publish);
        if (file.IsInvalid || file.IsClosed || offset < 0 || destination.Length is < 1 or > 4096)
            throw new ArgumentOutOfRangeException(nameof(destination));
        return TryTimer(TimeSpan.Zero, outcome =>
        {
            if (outcome != SocketReadiness.Ready) { publish(outcome, 0); return; }
            int count;
            try { count = RandomAccess.Read(file, destination.Span, offset); }
            catch (IOException) { publish(SocketReadiness.Failed, 0); return; }
            catch (ObjectDisposedException) { publish(SocketReadiness.Closed, 0); return; }
            publish(SocketReadiness.Ready, count);
        });
    }

    private Watch? TryWatchProcess(PosixProcessDescriptor descriptor,
        Func<(SocketReadiness State, int Count)> transfer, Action<SocketReadiness, int> publish)
    {
        Watch watch;
        lock (_gate)
        {
            if (_closed || _failure is not null ||
                _active.Count + _timers.Count + _processDescriptors.Count + _ready.Count + _delivering >= _capacity ||
                _processDescriptors.ContainsKey(descriptor)) return null;
            watch = new Watch(null, descriptor.Direction, long.MaxValue, outcome =>
            {
                if (outcome != SocketReadiness.Ready) { publish(outcome, 0); return; }
                var result = transfer();
                publish(result.State, result.Count);
            }, descriptor);
            _processDescriptors.Add(descriptor, watch);
        }
        Wake();
        return watch;
    }

    private static void ValidateDataLength(int length)
    {
        if (length is < 1 or > 65_536)
            throw new ArgumentOutOfRangeException(nameof(length));
    }

    private static void TransferReady(SocketReadiness outcome,
        Func<(int Count, SocketError Error)> transfer, Action<SocketReadiness, int> publish)
    {
        if (outcome != SocketReadiness.Ready) { publish(outcome, 0); return; }
        (int count, SocketError error) result;
        try { result = transfer(); }
        catch (SocketException failure) { publish(Disposition(failure.SocketErrorCode), 0); return; }
        catch (ObjectDisposedException) { publish(SocketReadiness.Closed, 0); return; }
        SocketReadiness disposition = Disposition(result.error);
        publish(disposition, disposition == SocketReadiness.Ready ? result.count : 0);
    }

    private static SocketReadiness Disposition(SocketError error) => error switch
    {
        SocketError.Success => SocketReadiness.Ready,
        SocketError.WouldBlock or SocketError.IOPending => SocketReadiness.Retry,
        _ => SocketReadiness.Failed
    };

    // These are the only data-plane syscalls in the provider. The private
    // helpers recheck the nonblocking invariant immediately before the call.
    // The host owns the socket mode until retirement; guest code cannot access it.
    private static Socket AcceptReady(Socket socket)
    {
        if (socket.Blocking) throw new InvalidOperationException();
        return socket.Accept();
    }

    private static int ReceiveReady(Socket socket, Span<byte> buffer, out SocketError error)
    {
        if (socket.Blocking) throw new InvalidOperationException();
        return socket.Receive(buffer, SocketFlags.None, out error);
    }

    private static int SendReady(Socket socket, ReadOnlySpan<byte> buffer, out SocketError error)
    {
        if (socket.Blocking) throw new InvalidOperationException();
        return socket.Send(buffer, SocketFlags.None, out error);
    }

    public bool Cancel(Watch watch) => Cancel(watch, wake: true);

    /// <summary>Without <paramref name="wake"/> the carrier publishes the end at
    /// its next poll, which is at most one bounded wait away.</summary>
    internal bool Cancel(Watch watch, bool wake)
    {
        ArgumentNullException.ThrowIfNull(watch);
        lock (_gate)
        {
            if (!CompleteLocked(watch, SocketReadiness.Cancelled)) return false;
        }
        if (wake) WakeOthers();
        return true;
    }

    /// <summary>Fence new registrations and queue terminal completions for
    /// the existing carrier. Drain PendingCount before retiring its pool.</summary>
    public void Close()
    {
        lock (_gate)
        {
            if (_closed) return;
            _closed = true;
            CompleteAllLocked(SocketReadiness.Closed);
        }
        Wake();
        foreach (SocketReadinessReactor member in OtherMembers()) member.Close();
    }

    private bool CompleteLocked(Watch watch, SocketReadiness outcome)
    {
        if (watch.ProcessDescriptor is { } descriptor)
        {
            if (!_processDescriptors.TryGetValue(descriptor, out Watch? current) || !ReferenceEquals(watch, current))
                return false;
            _processDescriptors.Remove(descriptor);
        }
        else if (watch.Socket is null)
        {
            if (!_timers.Remove(watch)) return false;
        }
        else
        {
            var key = new Interest(watch.Socket, watch.Direction);
            if (!_active.TryGetValue(key, out Watch? current) || !ReferenceEquals(current, watch))
                return false;
            _active.Remove(key);
            LinuxSocketInterest.Forget(watch);
        }
        _ready.Enqueue((watch, outcome));
        return true;
    }

    private void CompleteAllLocked(SocketReadiness outcome)
    {
        foreach (Watch watch in _active.Values)
        {
            LinuxSocketInterest.Forget(watch);
            _ready.Enqueue((watch, outcome));
        }
        _active.Clear();
        foreach (Watch timer in _timers)
            _ready.Enqueue((timer, outcome));
        _timers.Clear();
        foreach (Watch descriptor in _processDescriptors.Values)
            _ready.Enqueue((descriptor, outcome));
        _processDescriptors.Clear();
    }

    // The carrier of this reactor is not waiting in it while it runs this, and
    // its next poll sees what was registered or completed under the gate.
    private void WakeOthers()
    {
        if (!ReferenceEquals(ActorDispatchDomains.CurrentReactor, this)) Wake();
    }

    public void Wake()
    {
        // A second notification does not need another datagram until the
        // polling carrier has acknowledged the first. Keep the latch even
        // if the nonblocking UDP send fails due to a full socket buffer.
        if (Interlocked.CompareExchange(ref _wakePending, 1, 0) != 0) return;
        // A poll that is not waiting yet finds the latch and does not wait.
        if (Volatile.Read(ref _parked) == 0) return;
        try
        {
            ReadOnlySpan<byte> signal = stackalloc byte[] { 1 };
            _wakeWriter.Send(signal);
        }
        catch (SocketException failure) when (failure.SocketErrorCode is
                SocketError.WouldBlock or SocketError.NoBufferSpaceAvailable) { }
        catch (ObjectDisposedException) { }
        catch (SocketException failure)
        {
            lock (_gate) _failure ??= failure;
        }
    }

    public void Poll(bool mayWait)
    {
        if (Interlocked.CompareExchange(ref _polling, 1, 0) != 0)
            throw new InvalidOperationException("concurrent socket readiness poll");
        try { PollOwned(mayWait); }
        finally
        {
            _pollSnapshot.Clear();
            _pollProcessWatches.Clear();
            _pollReads.Clear();
            _pollWrites.Clear();
            _pollErrors.Clear();
            _readable.Clear();
            _writable.Clear();
            _failed.Clear();
            _processReadiness.Clear();
            Volatile.Write(ref _parked, 0);
            Volatile.Write(ref _polling, 0);
        }
    }

    private void PollOwned(bool mayWait)
    {
        int wait;
        lock (_gate)
        {
            if (_disposed) throw new ObjectDisposedException(nameof(SocketReadinessReactor));
            if (_failure is { } failure)
            {
                CompleteAllLocked(SocketReadiness.Failed);
                // Keep publishing all accepted completions before telling the
                // carrier loop that this readiness service cannot progress.
                if (_ready.Count == 0)
                    throw new InvalidOperationException("Socket readiness service failed", failure);
            }
            // An exchange acknowledges notifications preceding this snapshot.
            // A producer racing after it starts a new epoch and sends again.
            // Acknowledging at the socket drain could discard a notification
            // issued while the current snapshot was being delivered. Even
            // if the UDP datagram was dropped, an outstanding latch prevents
            // this poll from parking; the bounded wait covers a drop while
            // a poll is already parked.
            // Announce the wait first: then either the producer sees it and
            // sends, or this sees the latch.
            if (mayWait) Interlocked.Exchange(ref _parked, 1);
            bool notified = Interlocked.Exchange(ref _wakePending, 0) != 0;
            if (_kernel is null)
            {
                _pollSnapshot.AddRange(_active.Values);
                _pollSnapshot.AddRange(_timers);
                _pollSnapshot.AddRange(_processDescriptors.Values);
            }
            _pollProcessWatches.AddRange(_processDescriptors.Values);
            // A closed but still live reactor can park on its wake descriptor
            // after retiring pending completions. It admits no new watches.
            wait = mayWait && !notified && _ready.Count == 0 ? MaxPollMicroseconds : 0;
            if (wait > 0)
            {
                long now = Stopwatch.GetTimestamp();
                if (_kernel is not null) wait = Until(_earliest, now, wait);
                else foreach (Watch watch in _pollSnapshot) wait = Until(watch.Deadline, now, wait);
            }
        }
        if (_kernel is not null)
        {
            PollKernel(_kernel, wait);
            PublishReady();
            return;
        }

        _pollReads.Add(_wakeReader);
        foreach (Watch watch in _pollSnapshot)
        {
            if (watch.Socket is { } socket)
            {
                (watch.Direction == SelectMode.SelectRead ? _pollReads : _pollWrites).Add(socket);
                if (_failed.Add(socket)) _pollErrors.Add(socket);
            }
        }
        _failed.Clear();
        try
        {
            // Process descriptors share the socket reactor's carrier lease.
            foreach (Watch watch in _pollProcessWatches)
            {
                SocketReadiness outcome = watch.ProcessDescriptor!.ProbeReadiness();
                if (outcome == SocketReadiness.Retry) continue;
                _processReadiness.Add(watch, outcome);
                wait = 0;
            }
            Socket.Select(_pollReads, _pollWrites, _pollErrors, wait);
            // The notifications up to here have done their work: this carrier
            // now looks at its queue and takes a new snapshot before it waits.
            Volatile.Write(ref _parked, 0);
            Interlocked.Exchange(ref _wakePending, 0);
            foreach (Watch watch in _pollProcessWatches)
            {
                if (_processReadiness.ContainsKey(watch)) continue;
                SocketReadiness outcome = watch.ProcessDescriptor!.ProbeReadiness();
                if (outcome != SocketReadiness.Retry) _processReadiness.Add(watch, outcome);
            }
            if (_pollReads.Remove(_wakeReader)) DrainWake();
            long now = Stopwatch.GetTimestamp();
            foreach (Socket socket in _pollReads) _readable.Add(socket);
            foreach (Socket socket in _pollWrites) _writable.Add(socket);
            foreach (Socket socket in _pollErrors) _failed.Add(socket);
            lock (_gate)
            {
                // Socket registrations may have been cancelled/replaced while
                // Select was parked; only the exact captured Watch can win.
                foreach (Watch watch in _pollSnapshot)
                {
                    if (watch.ProcessDescriptor is not null)
                    {
                        if (_processReadiness.TryGetValue(watch, out SocketReadiness outcome))
                            CompleteLocked(watch, outcome);
                    }
                    else if (watch.Socket is not { } socket)
                    {
                        if (watch.Deadline <= now) CompleteLocked(watch, SocketReadiness.Ready);
                    }
                    else if (_failed.Contains(socket)) CompleteLocked(watch, SocketReadiness.Failed);
                    else if (watch.Deadline <= now) CompleteLocked(watch, SocketReadiness.TimedOut);
                    else if ((watch.Direction == SelectMode.SelectRead ? _readable : _writable).Contains(socket))
                        CompleteLocked(watch, SocketReadiness.Ready);
                }
            }
        }
        catch (Exception failure) when (failure is SocketException or ObjectDisposedException)
        {
            lock (_gate)
            {
                _failure ??= failure;
                CompleteAllLocked(SocketReadiness.Failed);
            }
        }
        PublishReady();
    }

    private static int Until(long deadline, long now, int wait) => (int)Math.Min(wait,
        Math.Ceiling(Math.Max(0, (deadline - (double)now) * 1_000_000 / Stopwatch.Frequency)));

    private void PollKernel(LinuxSocketInterest kernel, int wait)
    {
        foreach (Watch watch in _pollProcessWatches)
        {
            SocketReadiness outcome = watch.ProcessDescriptor!.ProbeReadiness();
            if (outcome == SocketReadiness.Retry) continue;
            _processReadiness.Add(watch, outcome);
            wait = 0;
        }
        int count = kernel.Harvest((wait + 999) / 1000);
        int error = count < 0 ? System.Runtime.InteropServices.Marshal.GetLastPInvokeError() : 0;
        // As after Select: this carrier now looks at its queue before it waits again.
        Volatile.Write(ref _parked, 0);
        Interlocked.Exchange(ref _wakePending, 0);
        foreach (Watch watch in _pollProcessWatches)
        {
            if (_processReadiness.ContainsKey(watch)) continue;
            SocketReadiness outcome = watch.ProcessDescriptor!.ProbeReadiness();
            if (outcome != SocketReadiness.Retry) _processReadiness.Add(watch, outcome);
        }
        long now = Stopwatch.GetTimestamp();
        bool woken = false;
        lock (_gate)
        {
            if (count < 0)
            {
                _failure ??= new System.ComponentModel.Win32Exception(error, "Socket readiness wait failed");
                CompleteAllLocked(SocketReadiness.Failed);
                return;
            }
            foreach (var (watch, outcome) in _processReadiness) CompleteLocked(watch, outcome);
            for (int index = 0; index < count; ++index)
            {
                LinuxSocketInterest.Entry? entry = kernel.Event(index, out uint state, out int descriptor, out bool wake);
                woken |= wake;
                if (entry is null) continue;
                // The same order as below for Select. An error shows in the transfer itself.
                bool failed = (state & LinuxSocketInterest.Urgent) != 0;
                const uint ended = LinuxSocketInterest.Hangup | LinuxSocketInterest.Failed;
                if (entry.Read is { } read && (failed || (state & (LinuxSocketInterest.Readable | ended)) != 0))
                    CompleteLocked(read, failed ? SocketReadiness.Failed :
                        read.Deadline <= now ? SocketReadiness.TimedOut : SocketReadiness.Ready);
                if (entry.Write is { } write && (failed || (state & (LinuxSocketInterest.Writable | ended)) != 0))
                    CompleteLocked(write, failed ? SocketReadiness.Failed :
                        write.Deadline <= now ? SocketReadiness.TimedOut : SocketReadiness.Ready);
                if (kernel.TryRearm(descriptor, entry)) continue;
                if (entry.Read is { } lostRead) CompleteLocked(lostRead, SocketReadiness.Failed);
                if (entry.Write is { } lostWrite) CompleteLocked(lostWrite, SocketReadiness.Failed);
            }
            if (_earliest <= now) ExpireLocked(now);
        }
        if (woken) DrainWake();
    }

    private void ExpireLocked(long now)
    {
        _earliest = long.MaxValue;
        foreach (Watch watch in _active.Values) Consider(watch);
        foreach (Watch watch in _timers) Consider(watch);
        foreach (Watch watch in _pollSnapshot)
            CompleteLocked(watch, watch.Socket is null ? SocketReadiness.Ready : SocketReadiness.TimedOut);
        _pollSnapshot.Clear();

        void Consider(Watch watch)
        {
            if (watch.Deadline <= now) _pollSnapshot.Add(watch);
            else _earliest = Math.Min(_earliest, watch.Deadline);
        }
    }

    private void DrainWake()
    {
        Span<byte> buffer = stackalloc byte[32];
        // More wake datagrams may arrive while draining. Leave remaining
        // readability for the next carrier poll rather than monopolize it.
        for (int i = 0; i < MaxPerPoll; ++i)
        {
            // Asking first is much cheaper than the exception of an empty read.
            if (_wakeReader.Available == 0) break;
            try { _wakeReader.Receive(buffer); }
            catch (SocketException failure) when (failure.SocketErrorCode == SocketError.WouldBlock) { break; }
        }
    }

    private void PublishReady()
    {
        for (int i = 0; i < MaxPerPoll; ++i)
        {
            (Watch Watch, SocketReadiness Outcome) item;
            lock (_gate)
            {
                if (!_ready.TryDequeue(out item)) break;
                ++_delivering;
            }
            try { item.Watch.Publish(item.Outcome); }
            catch (Exception failure)
            {
                // A failing trusted publisher cannot strand peer registrations.
                lock (_gate)
                {
                    _failure ??= failure;
                    CompleteAllLocked(SocketReadiness.Failed);
                }
            }
            finally { lock (_gate) --_delivering; }
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            if (_active.Count + _timers.Count + _processDescriptors.Count + _ready.Count + _delivering != 0)
                throw new InvalidOperationException("close and drain socket watches before disposal");
            _disposed = true;
            _closed = true;
        }
        foreach (SocketReadinessReactor member in OtherMembers()) member.Dispose();
        _kernel?.Dispose();
        _wakeWriter.Dispose();
        _wakeReader.Dispose();
    }
}

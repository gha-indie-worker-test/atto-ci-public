using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Ores.Net.Runtime;

/// <summary>
/// Actor-private bounded byte transport prototype. No closures, methods, pointers,
/// reflection-created types, or mutable objects cross a mailbox boundary.
/// </summary>
// This is a LOCAL mailbox capability, not a transferable wire-format token.
// The private random value prevents another mailbox with the same numeric ID
// and generation from accidentally satisfying capability checks.
[JsonConverter(typeof(ActorRefNoWireConverter))]
public readonly record struct ActorRef
{
    public ulong Id { get; }
    public ulong Generation { get; }
    internal Guid Nonce { get; }

    internal ActorRef(ulong id, ulong generation, Guid nonce)
    {
        Id = id;
        Generation = generation;
        Nonce = nonce;
    }

    // Never log the bearer nonce in generated record ToString output.
    public override string ToString() => $"ActorRef(Id={Id}, Generation={Generation})";
}

/// <summary>Explicitly deny using a local actor authority as JSON user data.
/// A wire address must be represented by a separate data-only schema and authenticated bridge.
/// </summary>
public sealed class ActorRefNoWireConverter : JsonConverter<ActorRef>
{
    public override ActorRef Read(ref Utf8JsonReader reader, Type typeToConvert,
        JsonSerializerOptions options) => throw new NotSupportedException(
        "ActorRef is local runtime authority and cannot be deserialized from JSON");

    public override void Write(Utf8JsonWriter writer, ActorRef value,
        JsonSerializerOptions options) => throw new NotSupportedException(
        "ActorRef is local runtime authority and cannot be serialized as JSON data");
}

public sealed class ActorMailbox : IDisposable
{
    public const int MaxMessageBytes = 1024 * 1024;
    public const int MaxMailboxMessages = 4096;
    public const int MaxMailboxBytes = 16 * MaxMessageBytes;

    private readonly object _gate = new();
    // Control ticks must never be confused with user-supplied zero-byte
    // messages. The envelope kind is runtime-owned and not on the wire.
    // Native backing is never exposed to retainable ReadOnlyMemory handlers.
    // Value metadata lives inside the bounded queue; payload ownership is unchanged.
    private readonly record struct Envelope(byte[]? Payload,
        NativeFixedBufferPoolV1.MailboxReceipt? NativeLease, int Length, bool IsControl, long Mail = 0);
    private readonly Queue<Envelope> _messages = new();
    private readonly ulong _id;
    private readonly int _maxMessages;
    private readonly int _maxQueuedBytes;
    private readonly NativeFixedBufferPoolV1? _nativePool;
    private readonly FixedBufferActorIdentity _nativeIdentity;
    private readonly Envelope[]? _nativeBatchStage;
    private ulong _generation = 1;
    private Guid _nonce;
    private Func<Guid> _nextNonce = Guid.NewGuid;
    private int _queuedBytes;
    private bool _closed;
    private bool _disposed;
    // Host-owned logical actor I/O envelopes are revoked when this mailbox
    // generation stops. Callbacks run OUTSIDE _gate to avoid the lock order
    // inversion (I/O gate -> mailbox gate) used by envelope reads/writes.
    private readonly List<Action> _ioRetireCallbacks = new();
    private const int MaxIoRetireCallbacks = 64;

    public ActorMailbox(ulong id, int maxMessages = 1024, int maxQueuedBytes = 4 * MaxMessageBytes)
    {
        if (id == 0)
            throw new ArgumentOutOfRangeException(nameof(id), "Actor ID must be positive");
        if (maxMessages <= 0 || maxMessages > MaxMailboxMessages)
            throw new ArgumentOutOfRangeException(nameof(maxMessages), "Message capacity must be positive");
        if (maxQueuedBytes <= 0 || maxQueuedBytes > MaxMailboxBytes)
            throw new ArgumentOutOfRangeException(nameof(maxQueuedBytes), "Byte capacity must be positive");
        _id = id;
        _maxMessages = maxMessages;
        _maxQueuedBytes = maxQueuedBytes;
        // Mint runtime authority only after rejecting invalid capacities.
        _nonce = _nextNonce();
        if (_nonce == Guid.Empty)
            throw new InvalidOperationException("Actor mailbox capability must not be empty");
    }

    // Trusted ActorRuntime-only mode; no shared native pool across mailboxes.
    internal ActorMailbox(ulong id, int maxMessages, int maxQueuedBytes,
        int nativeSlotBytes, ActorArenaBudget nativeBudget)
        : this(id, maxMessages, maxQueuedBytes)
    {
        if (nativeSlotBytes <= 0 || nativeSlotBytes > 4096 ||
            nativeSlotBytes > maxQueuedBytes)
            throw new ArgumentOutOfRangeException(nameof(nativeSlotBytes));
        ArgumentNullException.ThrowIfNull(nativeBudget);
        // Allocate bounded metadata before reserving native storage.
        _nativeBatchStage = new Envelope[maxMessages];
        _nativePool = new NativeFixedBufferPoolV1(
            maxMessages, nativeSlotBytes, nativeBudget);
        _nativeIdentity = new FixedBufferActorIdentity(1, id, _generation);
    }

    internal bool HasNativeBacking => _nativePool is not null;

    public ActorRef CurrentRef
    {
        get { lock (_gate) return new ActorRef(_id, _generation, _nonce); }
    }

    public int QueuedMessages
    {
        get { lock (_gate) return _messages.Count; }
    }

    internal bool Authorizes(ActorRef destination)
    {
        lock (_gate)
        {
            return !_closed &&
                destination.Id == _id &&
                destination.Generation == _generation &&
                destination.Nonce == _nonce;
        }
    }

    internal void RegisterIoRetirement(ActorRef generation, Action retire)
    {
        ArgumentNullException.ThrowIfNull(retire);
        lock (_gate)
        {
            if (_disposed || _closed || generation.Id != _id ||
                generation.Generation != _generation || generation.Nonce != _nonce)
                throw new InvalidOperationException("Actor I/O cannot bind a stale or stopped mailbox");
            if (_ioRetireCallbacks.Count >= MaxIoRetireCallbacks)
                throw new InvalidOperationException("Actor I/O envelope registration quota exceeded");
            _ioRetireCallbacks.Add(retire);
        }
    }

    // Call only while _gate is held; invocation MUST happen after the lock.
    private Action[] DetachIoRetireCallbacksLocked()
    {
        Action[] callbacks = _ioRetireCallbacks.ToArray();
        _ioRetireCallbacks.Clear();
        return callbacks;
    }

    private static void RetireIo(Action[] callbacks)
    {
        foreach (Action callback in callbacks)
            callback();
    }

    // Runtime callers may check admission before starting a worker. The
    // actual Send checks again under this gate before publishing any bytes.
    internal void ValidateAdmission(ActorRef destination, int length)
    {
        lock (_gate)
            ValidateSendLocked(destination, length);
    }

    public void Send(ActorRef destination, ReadOnlySpan<byte> data)
    {
        lock (_gate)
        {
            ValidateSendLocked(destination, data.Length);
            if (_nativePool is null)
            {
                byte[] ownedCopy = data.IsEmpty ? Array.Empty<byte>() : data.ToArray();
                _messages.Enqueue(new Envelope(ownedCopy, null,
                    ownedCopy.Length, IsControl: false));
            }
            else
            {
                var lease = _nativePool.TryStoreMailbox(_nativeIdentity, data) ??
                    throw new InvalidOperationException("Native mailbox capacity exhausted");
                try
                {
                    _messages.Enqueue(new Envelope(null, lease, data.Length, IsControl: false));
                }
                catch
                {
                    _nativePool.ReleaseMailbox(lease, _nativeIdentity);
                    throw;
                }
            }
            _queuedBytes += data.Length;
        }
    }

    /// <summary>
    /// Only the trusted in-assembly scheduler may enqueue dispatch control.
    /// An empty user Send is always USER DATA, never scheduler authority.
    /// Control tokens participate in the same bounded FIFO message quota.
    /// </summary>
    internal void EnqueueTrustedDispatch(ActorRef destination, long mail = 0)
    {
        lock (_gate)
        {
            ValidateSendLocked(destination, 0);
            _messages.Enqueue(new Envelope(Array.Empty<byte>(), null, 0, IsControl: true, mail));
        }
    }

    /// <summary>Whether <see cref="EnqueueTrustedDispatch"/> has capacity for one more message.</summary>
    internal bool HasDispatchRoom
    {
        get { lock (_gate) return _messages.Count < _maxMessages && _queuedBytes <= _maxQueuedBytes; }
    }

    private void ValidateSendLocked(ActorRef destination, int length)
    {
        if (_closed || destination.Id != _id ||
            destination.Generation != _generation || destination.Nonce != _nonce)
            throw new InvalidOperationException("Actor reference is stale or mailbox is closed");

        // Match Forge: check receiver authority before disclosing payload sizes.
        if (length > MaxMessageBytes)
            throw new ArgumentOutOfRangeException("data", "Message exceeds 1 MiB");
        if (length < 0)
            throw new ArgumentOutOfRangeException(nameof(length));
        if (_nativePool is not null && length > _nativePool.SlotSize)
            throw new ArgumentOutOfRangeException(nameof(length),
                "Native mailbox message exceeds its fixed native slot");
        if (_messages.Count >= _maxMessages || _queuedBytes > _maxQueuedBytes ||
            length > _maxQueuedBytes - _queuedBytes)
            throw new InvalidOperationException("Mailbox capacity exceeded");
    }

    /// <summary>
    /// Host-only transactional admission for one actor receive turn. All
    /// emitted DATA frames reach this *single* target mailbox together, or
    /// none do. A batch acknowledgement means mailbox admission, not remote
    /// processing or exactly-once execution.
    ///
    /// This is NOT forward_all across separate mailboxes: fan-out requires
    /// per-edge partial-success receipts unless a higher-level coordinator
    /// explicitly implements cross-mailbox transactions.
    /// </summary>
    public void SendBatchAtomic(
        ActorRef destination, IReadOnlyList<ReadOnlyMemory<byte>> messages)
    {
        ArgumentNullException.ThrowIfNull(messages);
        lock (_gate)
        {
            // Authorize before inspecting untrusted payload sizes. The
            // generation and nonce are checked under the very same lock
            // that publishes all envelopes and serializes Stop/Restart.
            ValidateSendLocked(destination, 0);
            if (messages.Count == 0) return;
            if (messages.Count > _maxMessages - _messages.Count)
                throw new InvalidOperationException("Mailbox capacity exceeded");

            var total = 0;
            foreach (var message in messages)
            {
                if (message.Length > MaxMessageBytes)
                    throw new ArgumentOutOfRangeException(nameof(messages),
                        "Message exceeds 1 MiB");
                // Subtraction avoids signed arithmetic wraparound and
                // rejects the whole receive turn without partial publication.
                if (message.Length > _maxQueuedBytes - _queuedBytes - total)
                    throw new InvalidOperationException("Mailbox capacity exceeded");
                total += message.Length;
            }

            // Pre-size all storage and snapshot borrowed sender memory
            // before the first queue mutation. Copy failures leave the
            // mailbox, generation and counters exactly as they were.
            // Envelopes use the same runtime-owned storage as Send: managed
            // copies, or fixed native leases when this mailbox has a pool.
            var staged = new Envelope[messages.Count];
            try
            {
                for (var i = 0; i < messages.Count; ++i)
                {
                    if (_nativePool is null)
                    {
                        byte[] ownedCopy = messages[i].ToArray();
                        staged[i] = new Envelope(ownedCopy, null,
                            ownedCopy.Length, IsControl: false);
                    }
                    else
                    {
                        var message = messages[i];
                        var lease = _nativePool.TryStoreMailbox(_nativeIdentity, message.Span) ??
                            throw new InvalidOperationException("Native mailbox capacity exhausted");
                        staged[i] = new Envelope(null, lease, message.Length, IsControl: false);
                    }
                }
                _messages.EnsureCapacity(checked(_messages.Count + staged.Length));
            }
            catch
            {
                // Some payloads may already be staged when allocation fails.
                // Never leave copies of rejected actor DATA in managed heap,
                // and return every acquired native lease to the pool.
                foreach (var envelope in staged)
                {
                    // A default, uninitialized staged value has neither owned resource.
                    // An admitted empty DATA envelope still has a non-null payload or lease.
                    if (envelope.Payload is not null)
                        CryptographicOperations.ZeroMemory(envelope.Payload);
                    if (envelope.NativeLease is not null)
                        _nativePool!.ReleaseMailbox(envelope.NativeLease.Value, _nativeIdentity);
                }
                throw;
            }
            // Queue.Enqueue cannot grow after EnsureCapacity. Under our
            // exclusive lock, Stop and readers cannot observe a prefix.
            foreach (var envelope in staged)
                _messages.Enqueue(envelope);
            _queuedBytes += total;
        }
    }

    /// <summary>
    /// Trusted synchronous native-only batch admission. Packed bytes and frame
    /// lengths are borrowed for this call; callers must not mutate them
    /// concurrently. No arbitrary list callbacks run under the mailbox gate.
    /// The staged metadata is owned by this mailbox and cleared on every exit.
    /// </summary>
    internal void SendPackedBatchAtomic(ActorRef destination,
        scoped ReadOnlySpan<byte> packed, scoped ReadOnlySpan<int> lengths)
    {
        lock (_gate)
        {
            ValidateSendLocked(destination, 0);
            if (_nativePool is null || _nativeBatchStage is null)
                throw new InvalidOperationException("Packed batch requires native storage");
            if (lengths.Length > _maxMessages - _messages.Count)
                throw new InvalidOperationException("Mailbox capacity exceeded");
            int total = 0;
            foreach (int length in lengths)
            {
                if (length < 0 || length > _nativePool.SlotSize ||
                    length > packed.Length - total)
                    throw new ArgumentOutOfRangeException(nameof(lengths));
                if (length > _maxQueuedBytes - _queuedBytes - total)
                    throw new InvalidOperationException("Mailbox capacity exceeded");
                total += length;
            }
            if (total != packed.Length)
                throw new ArgumentException("Packed length mismatch", nameof(packed));
            if (lengths.IsEmpty) return;

            // Grow the queue, if necessary, before acquiring any receipt.
            _messages.EnsureCapacity(checked(_messages.Count + lengths.Length));
            int staged = 0;
            int offset = 0;
            try
            {
                for (int i = 0; i < lengths.Length; ++i)
                {
                    int length = lengths[i];
                    var receipt = _nativePool.TryStoreMailbox(_nativeIdentity,
                        packed.Slice(offset, length)) ??
                        throw new InvalidOperationException("Native mailbox capacity exhausted");
                    _nativeBatchStage[staged++] = new Envelope(null, receipt, length, false);
                    offset += length;
                }
            }
            catch
            {
                for (int i = 0; i < staged; ++i)
                {
                    _nativePool.ReleaseMailbox(_nativeBatchStage[i].NativeLease!.Value, _nativeIdentity);
                    _nativeBatchStage[i] = default;
                }
                throw;
            }

            // Queue capacity was ensured before staging and no external code
            // runs in this locked section. Publication cannot observe a prefix.
            for (int i = 0; i < staged; ++i)
            {
                _messages.Enqueue(_nativeBatchStage[i]);
                _nativeBatchStage[i] = default;
            }
            _queuedBytes += total;
        }
    }

    /// <summary>
    /// Trusted synchronous copy into caller-owned storage. Never exposes a
    /// pooled pointer or a retainable view. Empty, CONTROL-front and short
    /// destinations return false without changing the FIFO or destination.
    /// A successful empty DATA receive is distinguished by the true result.
    /// </summary>
    internal bool TryReceiveInto(scoped Span<byte> destination, out int written)
    {
        lock (_gate)
        {
            written = 0;
            if (_closed || _messages.Count == 0)
                return false;
            Envelope front = _messages.Peek();
            if (front.IsControl || front.Length > destination.Length)
                return false;
            if (front.NativeLease is not null)
                _nativePool!.CopyOutAndRelease(front.NativeLease.Value, _nativeIdentity,
                    destination[..front.Length]);
            else
            {
                front.Payload!.AsSpan().CopyTo(destination);
                CryptographicOperations.ZeroMemory(front.Payload!);
            }
            _ = _messages.Dequeue();
            _queuedBytes -= front.Length;
            written = front.Length;
            return true;
        }
    }

    public enum PollStatus { Message, OpenEmpty, Closed, Stale, ControlPending }

    // Host-only generation-pinned DATA dequeue. The check and consumption
    // share the same lock as Stop, Restart and publication.
    internal PollStatus Poll(ActorRef expected, out byte[]? payload)
    {
        lock (_gate)
        {
            payload = null;
            if (expected.Id != _id || expected.Generation != _generation ||
                expected.Nonce != _nonce)
                return PollStatus.Stale;
            if (_closed) return PollStatus.Closed;
            if (_messages.Count == 0) return PollStatus.OpenEmpty;
            if (_messages.Peek().IsControl) return PollStatus.ControlPending;
            // Monitor locks are reentrant. Preserve the existing native lease
            // and owned-copy dequeue path without exposing a pooled pointer.
            if (!TryReceive(out payload))
                throw new InvalidOperationException("DATA poll invariant");
            return PollStatus.Message;
        }
    }

    // Trusted scheduler inspection only. Never consume or expose a receipt.
    // An unconfigured generated dispatch cannot block independent CONTROL.
    internal bool HasRunnableOrdinaryHead(bool canDispatchReceipt)
    {
        lock (_gate)
            return !_closed && _messages.Count != 0 &&
                (!_messages.Peek().IsControl || canDispatchReceipt);
    }

    public bool TryReceive(out byte[]? payload)
    {
        lock (_gate)
        {
            if (_messages.Count == 0)
            {
                payload = null;
                return false;
            }
            if (_messages.Peek().IsControl)
            {
                // Generic receive cannot steal an internal scheduler receipt.
                payload = null;
                return false;
            }
            Envelope front = _messages.Peek();
            if (front.NativeLease is not null)
            {
                // The guest callback can retain ReadOnlyMemory. A dedicated
                // managed array is mandatory until a borrow-only Span ABI.
                byte[] delivered = new byte[front.Length];
                _nativePool!.CopyOutAndRelease(front.NativeLease.Value, _nativeIdentity, delivered);
                payload = delivered;
            }
            else
                payload = front.Payload!;
            _ = _messages.Dequeue();
            _queuedBytes -= front.Length;
            return true;
        }
    }

    /// <summary>
    /// AF07 generation- and nonce-pinned mailbox stop. A stale or foreign
    /// local ActorRef cannot erase queued bytes or close a replacement
    /// incarnation. This is host-runtime authority, not guest actor lowering.
    /// </summary>
    public bool TryStop(ActorRef expected)
    {
        Action[] callbacks;
        lock (_gate)
        {
            if (expected.Id != _id || expected.Generation != _generation ||
                expected.Nonce != _nonce)
                return false;
            _closed = true;
            DiscardPending();
            _queuedBytes = 0;
            _nativePool?.Retire();
            callbacks = DetachIoRetireCallbacksLocked();
        }
        RetireIo(callbacks);
        return true; // Repeated stop of this incarnation is idempotent.
    }

    /// <summary>
    /// One FIFO-backed synchronous actor tick. Only an admitted empty
    /// control envelope can schedule the narrow generated Counter method.
    /// A nonempty user message is never removed, consumed or reclassified
    /// as an actor tick. Called only under the owning host admission lock.
    /// </summary>
    internal bool TryReceiveEmptyDispatch(out long mail)
    {
        lock (_gate)
        {
            mail = 0;
            if (_closed || _messages.Count == 0 ||
                !_messages.Peek().IsControl)
                return false;
            mail = _messages.Dequeue().Mail; // Empty envelope: no user bytes to leak.
            return true;
        }
    }

    public void Stop()
    {
        Action[] callbacks;
        lock (_gate)
        {
            _closed = true;
            DiscardPending();
            _queuedBytes = 0;
            _nativePool?.Retire();
            callbacks = DetachIoRetireCallbacksLocked();
        }
        RetireIo(callbacks);
    }

    // Called only while holding _gate. The sender's input was copied on
    // admission, so zeroing pending envelopes never mutates sender buffers.
    // Delivered arrays have been transferred to callers and are not ours to erase.
    private void DiscardPending()
    {
        foreach (var envelope in _messages)
        {
            if (envelope.NativeLease is not null)
                _nativePool!.ReleaseMailbox(envelope.NativeLease.Value, _nativeIdentity);
            else if (envelope.Payload is not null)
                CryptographicOperations.ZeroMemory(envelope.Payload);
        }
        _messages.Clear();
    }

    /// <summary>
    /// Permanently retire mailbox authority and erase pending owned messages.
    /// Unlike Stop(), Dispose() must never allow a later Restart().
    /// </summary>
    public void Dispose()
    {
        Action[] callbacks;
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            _closed = true;
            DiscardPending();
            _queuedBytes = 0;
            _nativePool?.Retire();
            callbacks = DetachIoRetireCallbacksLocked();
        }
        RetireIo(callbacks);
    }

    /// <summary>Invalidate old references; local numeric IDs are not secure distributed capabilities.</summary>
    public ActorRef Restart()
    {
        Action[] callbacks;
        ActorRef fresh;
        lock (_gate)
        {
            if (_disposed)
                throw new ObjectDisposedException(nameof(ActorMailbox),
                    "Disposed mailbox authority cannot be restarted");
            if (_nativePool is not null)
                throw new InvalidOperationException(
                    "Native pool restart requires a newly constructed actor incarnation");
            if (_generation == ulong.MaxValue)
                throw new OverflowException("Actor generation exhausted");
            var nextNonce = _nextNonce();
            if (nextNonce == Guid.Empty || nextNonce == _nonce)
                throw new InvalidOperationException("Restart requires fresh actor authority");
            _generation++;
            _nonce = nextNonce;
            _closed = false;
            DiscardPending();
            _queuedBytes = 0;
            _nativePool?.Retire();
            callbacks = DetachIoRetireCallbacksLocked();
            fresh = new ActorRef(_id, _generation, _nonce);
        }
        RetireIo(callbacks);
        return fresh;
    }
}


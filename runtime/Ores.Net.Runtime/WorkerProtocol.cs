using System.Buffers.Binary;
using System.Text;

namespace Ores.Net.Runtime;

public enum WorkerFrameKind : byte
{
    Ready = 1,
    Invoke = 2,
    Cancel = 3,
    Response = 4,
    Error = 5,
    Shutdown = 6
}

/// <summary>
/// Versioned, bounded stdio frame for a statically linked Oreslang NativeAOT worker.
/// V1 is intentionally UTF-8/string only. The current scalar .NET bootstrap accepts
/// an empty Invoke payload and returns its i64 result as invariant UTF-8 text.
/// </summary>
public sealed record WorkerFrame(
    WorkerFrameKind Kind,
    ulong RequestId,
    long DeadlineUnixMilliseconds,
    string Payload)
{
    public static WorkerFrame Ready() =>
        new(WorkerFrameKind.Ready, 0, 0, WorkerProtocol.ReadyPayload);

    public static WorkerFrame Invoke(
        ulong requestId,
        long deadlineUnixMilliseconds,
        string payload = "") =>
        new(WorkerFrameKind.Invoke, requestId, deadlineUnixMilliseconds, payload);

    public static WorkerFrame Cancel(ulong requestId) =>
        new(WorkerFrameKind.Cancel, requestId, 0, "");

    public static WorkerFrame Response(ulong requestId, string payload) =>
        new(WorkerFrameKind.Response, requestId, 0, payload);

    public static WorkerFrame Error(ulong requestId, string code) =>
        new(WorkerFrameKind.Error, requestId, 0, code);

    public static WorkerFrame Shutdown() =>
        new(WorkerFrameKind.Shutdown, 0, 0, "");
}

public static class WorkerProtocol
{
    public const uint Magic = 0x4f525731; // "ORW1"
    public const byte Version = 1;
    public const int HeaderBytes = 28;
    public const int MaxPayloadBytes = 1024 * 1024;
    public const int MaxInvocationMilliseconds = 30_000;
    public const string ReadyPayload = "oreslang-dotnet-worker/1";

    private static readonly UTF8Encoding StrictUtf8 = new(false, true);

    public static async ValueTask WriteFrameAsync(
        Stream output,
        WorkerFrame frame,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(output);
        ArgumentNullException.ThrowIfNull(frame);
        Validate(frame);

        var payloadBytes = StrictUtf8.GetBytes(frame.Payload);
        var header = new byte[HeaderBytes];
        BinaryPrimitives.WriteUInt32BigEndian(header.AsSpan(0, 4), Magic);
        header[4] = Version;
        header[5] = (byte)frame.Kind;
        BinaryPrimitives.WriteUInt16BigEndian(header.AsSpan(6, 2), 0);
        BinaryPrimitives.WriteUInt64BigEndian(header.AsSpan(8, 8), frame.RequestId);
        BinaryPrimitives.WriteInt64BigEndian(
            header.AsSpan(16, 8), frame.DeadlineUnixMilliseconds);
        BinaryPrimitives.WriteInt32BigEndian(
            header.AsSpan(24, 4), payloadBytes.Length);

        await output.WriteAsync(header, cancellationToken).ConfigureAwait(false);
        if (payloadBytes.Length != 0)
            await output.WriteAsync(payloadBytes, cancellationToken).ConfigureAwait(false);
        await output.FlushAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Async counterpart used by supervisors so cancellation/deadline expiry can
    /// interrupt pipe reads without dedicating an unbounded blocked thread.
    /// </summary>
    public static async ValueTask<WorkerFrame?> ReadFrameAsync(
        Stream input,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(input);

        var header = new byte[HeaderBytes];
        var first = await input.ReadAsync(
            header.AsMemory(0, 1),
            cancellationToken).ConfigureAwait(false);
        if (first == 0) return null;
        await ReadExactlyAsync(
            input,
            header.AsMemory(1),
            cancellationToken).ConfigureAwait(false);

        if (BinaryPrimitives.ReadUInt32BigEndian(header.AsSpan(0, 4)) != Magic)
            throw new FormatException("worker frame magic mismatch");
        if (header[4] != Version)
            throw new FormatException("unsupported worker protocol version");
        if (BinaryPrimitives.ReadUInt16BigEndian(header.AsSpan(6, 2)) != 0)
            throw new FormatException("worker frame flags must be zero");

        var kindByte = header[5];
        if (kindByte < (byte)WorkerFrameKind.Ready ||
            kindByte > (byte)WorkerFrameKind.Shutdown)
            throw new FormatException("unknown worker frame kind");
        var kind = (WorkerFrameKind)kindByte;
        var requestId = BinaryPrimitives.ReadUInt64BigEndian(header.AsSpan(8, 8));
        var deadline = BinaryPrimitives.ReadInt64BigEndian(header.AsSpan(16, 8));
        var payloadLength = BinaryPrimitives.ReadInt32BigEndian(header.AsSpan(24, 4));
        if (payloadLength < 0 || payloadLength > MaxPayloadBytes)
            throw new FormatException("worker frame payload exceeds 1 MiB");

        var payloadBytes = new byte[payloadLength];
        if (payloadLength != 0)
            await ReadExactlyAsync(
                input,
                payloadBytes,
                cancellationToken).ConfigureAwait(false);

        string payload;
        try
        {
            payload = StrictUtf8.GetString(payloadBytes);
        }
        catch (DecoderFallbackException ex)
        {
            throw new FormatException(
                "worker frame payload is not strict UTF-8",
                ex);
        }

        var frame = new WorkerFrame(kind, requestId, deadline, payload);
        Validate(frame);
        return frame;
    }

    public static string? ValidateDeadline(
        long deadlineUnixMilliseconds,
        long nowUnixMilliseconds,
        int maxInvocationMilliseconds = MaxInvocationMilliseconds)
    {
        if (maxInvocationMilliseconds is < 1 or > MaxInvocationMilliseconds)
            throw new ArgumentOutOfRangeException(nameof(maxInvocationMilliseconds));
        if (nowUnixMilliseconds < 0 ||
            nowUnixMilliseconds > long.MaxValue - maxInvocationMilliseconds)
            return "host-clock-invalid";
        if (deadlineUnixMilliseconds <= nowUnixMilliseconds)
            return "deadline-expired";
        if (deadlineUnixMilliseconds >
            nowUnixMilliseconds + maxInvocationMilliseconds)
            return "deadline-exceeds-worker-limit";
        return null;
    }

    private static void Validate(WorkerFrame frame)
    {
        int payloadBytes;
        try
        {
            payloadBytes = StrictUtf8.GetByteCount(frame.Payload);
        }
        catch (EncoderFallbackException ex)
        {
            throw new FormatException("worker frame payload is not valid Unicode", ex);
        }
        if (payloadBytes > MaxPayloadBytes)
            throw new FormatException("worker frame payload exceeds 1 MiB");

        switch (frame.Kind)
        {
            case WorkerFrameKind.Ready:
                Require(frame.RequestId == 0 && frame.DeadlineUnixMilliseconds == 0,
                    "ready frame cannot carry request authority");
                Require(frame.Payload == ReadyPayload,
                    "ready frame payload mismatch");
                return;

            case WorkerFrameKind.Invoke:
                Require(frame.RequestId != 0, "invoke request id must be nonzero");
                Require(frame.DeadlineUnixMilliseconds > 0,
                    "invoke deadline must be positive");
                return;

            case WorkerFrameKind.Cancel:
                Require(frame.RequestId != 0, "cancel request id must be nonzero");
                Require(frame.DeadlineUnixMilliseconds == 0 && frame.Payload.Length == 0,
                    "cancel frame must not carry deadline or payload");
                return;

            case WorkerFrameKind.Response:
                Require(frame.RequestId != 0, "response request id must be nonzero");
                Require(frame.DeadlineUnixMilliseconds == 0,
                    "response frame cannot carry deadline");
                return;

            case WorkerFrameKind.Error:
                Require(frame.RequestId != 0, "error request id must be nonzero");
                Require(frame.DeadlineUnixMilliseconds == 0,
                    "error frame cannot carry deadline");
                Require(IsErrorCode(frame.Payload),
                    "error payload must be a bounded lowercase code");
                return;

            case WorkerFrameKind.Shutdown:
                Require(frame.RequestId == 0 && frame.DeadlineUnixMilliseconds == 0 &&
                    frame.Payload.Length == 0,
                    "shutdown frame must be empty");
                return;

            default:
                throw new FormatException("unknown worker frame kind");
        }
    }

    private static bool IsErrorCode(string value)
    {
        if (value.Length is < 1 or > 96) return false;
        foreach (var ch in value)
        {
            if ((ch >= 'a' && ch <= 'z') ||
                (ch >= '0' && ch <= '9') ||
                ch == '-')
                continue;
            return false;
        }
        return true;
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new FormatException(message);
    }

    private static async ValueTask ReadExactlyAsync(
        Stream input,
        Memory<byte> destination,
        CancellationToken cancellationToken)
    {
        var read = 0;
        while (read < destination.Length)
        {
            var n = await input.ReadAsync(
                destination[read..],
                cancellationToken).ConfigureAwait(false);
            if (n == 0)
                throw new EndOfStreamException("truncated worker frame");
            read += n;
        }
    }
}

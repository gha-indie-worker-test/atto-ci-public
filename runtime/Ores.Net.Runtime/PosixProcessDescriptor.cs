using System.Runtime.InteropServices;
using System.Net.Sockets;

namespace Ores.Net.Runtime;

/// <summary>Trusted process-owned POSIX descriptor capability. The owner maintains
/// nonblocking mode until its shared-reactor registrations have retired.</summary>
internal sealed unsafe partial class PosixProcessDescriptor : IDisposable
{
    private const int GetFlags = 3, SetFlags = 4;
    private const short In = 0x001, Out = 0x004, Error = 0x008, Hangup = 0x010, Invalid = 0x020;
    private readonly int _descriptor;
    private readonly int _originalFlags;
    private readonly int _nonblocking;
    internal SelectMode Direction { get; }
    private bool _disposed;

    internal PosixProcessDescriptor(int descriptor, SelectMode direction)
    {
        if (!OperatingSystem.IsLinux() && !OperatingSystem.IsMacOS())
            throw new PlatformNotSupportedException("POSIX process descriptor readiness");
        if (direction is not (SelectMode.SelectRead or SelectMode.SelectWrite))
            throw new ArgumentOutOfRangeException(nameof(direction));
        _descriptor = descriptor;
        Direction = direction;
        _nonblocking = OperatingSystem.IsMacOS() ? 0x0004 : 0x0800;
        _originalFlags = Fcntl(descriptor, GetFlags, 0);
        if (_originalFlags < 0 || Fcntl(descriptor, SetFlags, _originalFlags | _nonblocking) != 0)
            throw new IOException("Unable to configure process descriptor for readiness");
        int configured = Fcntl(descriptor, GetFlags, 0);
        if (configured < 0 || (configured & _nonblocking) == 0)
        {
            Fcntl(descriptor, SetFlags, _originalFlags);
            throw new IOException("Unable to verify process descriptor mode");
        }
    }

    internal SocketReadiness ProbeReadiness()
    {
        if (_disposed) return SocketReadiness.Closed;
        short events = Direction == SelectMode.SelectRead ? In : Out;
        PollEntry descriptor = new() { Descriptor = _descriptor, Events = events };
        int status = Poll(&descriptor, 1, 0);
        if (status < 0) return Marshal.GetLastPInvokeError() == 4
            ? SocketReadiness.Retry : SocketReadiness.Failed;
        // macOS cannot poll devices such as /dev/null and calls an open one
        // invalid. The nonblocking transfer itself then reports any failure.
        if ((descriptor.Returned & Invalid) != 0 && OperatingSystem.IsMacOS() && Fcntl(_descriptor, GetFlags, 0) >= 0)
            return SocketReadiness.Ready;
        if ((descriptor.Returned & (Error | Invalid)) != 0) return SocketReadiness.Failed;
        if ((descriptor.Returned & Hangup) != 0)
            return Direction == SelectMode.SelectRead ? SocketReadiness.Ready : SocketReadiness.Failed;
        return (descriptor.Returned & events) != 0 ? SocketReadiness.Ready : SocketReadiness.Retry;
    }

    internal (SocketReadiness State, int Count) WriteReady(ReadOnlySpan<byte> bytes)
    {
        SocketReadiness mode = ValidateMode(SelectMode.SelectWrite);
        if (mode != SocketReadiness.Ready) return (mode, 0);
        fixed (byte* data = bytes)
            return TransferResult(Write(_descriptor, data, (nuint)bytes.Length));
    }

    internal (SocketReadiness State, int Count) ReadReady(Span<byte> bytes)
    {
        SocketReadiness mode = ValidateMode(SelectMode.SelectRead);
        if (mode != SocketReadiness.Ready) return (mode, 0);
        fixed (byte* data = bytes)
            return TransferResult(Read(_descriptor, data, (nuint)bytes.Length));
    }

    private SocketReadiness ValidateMode(SelectMode direction)
    {
        if (_disposed) return SocketReadiness.Closed;
        if (Direction != direction) return SocketReadiness.Failed;
        int flags = Fcntl(_descriptor, GetFlags, 0);
        return flags >= 0 && (flags & _nonblocking) != 0 ? SocketReadiness.Ready : SocketReadiness.Failed;
    }

    private static (SocketReadiness State, int Count) TransferResult(nint count)
    {
        if (count >= 0) return (SocketReadiness.Ready, checked((int)count));
        int error = Marshal.GetLastPInvokeError();
        return error is 4 or 11 or 35
            ? (SocketReadiness.Retry, 0) : (SocketReadiness.Failed, 0);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        if (Fcntl(_descriptor, SetFlags, _originalFlags) != 0)
            throw new IOException("Unable to restore process descriptor mode");
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PollEntry
    {
        internal int Descriptor;
        internal short Events, Returned;
    }

    private static int Fcntl(int descriptor, int command, int flags)
    {
        // Darwin arm64 variadic arguments are passed on the stack. The
        // imported fixed-signature call fills x2..x7 before the third actual
        // fcntl argument so that it is placed in the first stack slot.
        if (OperatingSystem.IsMacOS() && RuntimeInformation.ProcessArchitecture == Architecture.Arm64)
            return FcntlDarwinArm64(descriptor, command, 0, 0, 0, 0, 0, 0, flags);
        return FcntlNative(descriptor, command, flags);
    }

    [LibraryImport("libc", EntryPoint = "fcntl", SetLastError = true)]
    private static partial int FcntlNative(int descriptor, int command, int flags);
    [LibraryImport("libc", EntryPoint = "fcntl", SetLastError = true)]
    private static partial int FcntlDarwinArm64(int descriptor, int command,
        long padding0, long padding1, long padding2, long padding3, long padding4, long padding5, int flags);
    [LibraryImport("libc", EntryPoint = "poll", SetLastError = true)]
    private static partial int Poll(PollEntry* entries, nuint count, int timeoutMilliseconds);
    [LibraryImport("libc", EntryPoint = "write", SetLastError = true)]
    private static partial nint Write(int descriptor, byte* data, nuint count);
    [LibraryImport("libc", EntryPoint = "read", SetLastError = true)]
    private static partial nint Read(int descriptor, byte* data, nuint count);
}

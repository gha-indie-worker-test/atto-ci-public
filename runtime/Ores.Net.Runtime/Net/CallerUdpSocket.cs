using System.Buffers.Binary;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Ores.Net.Runtime.Net;

// Serialized by the caller scheduler. The only external endpoint is IPv4
// loopback, authorized under the same rules as the async transport.
internal sealed partial class CallerUdpSocket : IDisposable
{
    private const int Inet = 2, Datagram = 2, Udp = 17, AddressSize = 16;
    private const int Interrupted = 4, LinuxCloseOnExec = 0x80000, LinuxNonblocking = 0x800;
    private const uint DarwinCloseOnExec = 0x20006601; // _IO('f', 1), no data argument
    private const int DarwinDontWait = 0x80;
    private readonly SafeFileHandle socket;
    private readonly UdpLoopbackHost.Authorize authorize;

    private CallerUdpSocket(SafeFileHandle socket, UdpLoopbackHost.Authorize authorize)
    {
        this.socket = socket;
        this.authorize = authorize;
    }

    internal int Descriptor => socket.DangerousGetHandle().ToInt32();

    internal static unsafe CallerUdpSocket Bind(UdpLoopbackHost.Authorize authorize)
    {
        authorize(0, UdpLoopbackHost.Action.Bind);
        bool linux = OperatingSystem.IsLinux();
        int type = linux ? Datagram | LinuxCloseOnExec | LinuxNonblocking : Datagram;
        int descriptor = OpenSocket(Inet, type, Udp);
        if (descriptor < 0) throw Failure("socket", Marshal.GetLastPInvokeError());
        var handle = new SafeFileHandle((IntPtr)descriptor, ownsHandle: true);
        try
        {
            if (!linux && Control(descriptor, DarwinCloseOnExec) < 0)
                throw Failure("ioctl(FIOCLEX)", Marshal.GetLastPInvokeError());
            Span<byte> address = stackalloc byte[AddressSize];
            LoopbackAddress(address, 0);
            fixed (byte* pointer = address)
                if (BindSocket(descriptor, pointer, AddressSize) != 0)
                    throw Failure("bind", Marshal.GetLastPInvokeError());
            return new CallerUdpSocket(handle, authorize);
        }
        catch
        {
            handle.Dispose();
            throw;
        }
    }

    internal unsafe int LocalPort
    {
        get
        {
            authorize(0, UdpLoopbackHost.Action.Local);
            byte* address = stackalloc byte[AddressSize];
            uint length = AddressSize;
            if (SocketName(Descriptor, address, &length) != 0)
                throw Failure("getsockname", Marshal.GetLastPInvokeError());
            return ReadPeer(new ReadOnlySpan<byte>(address, AddressSize), length);
        }
    }

    internal unsafe UdpLoopbackHost.Packet? TryReceive(byte[] scratch)
    {
        authorize(0, UdpLoopbackHost.Action.Local);
        byte* address = stackalloc byte[AddressSize];
        uint length = AddressSize;
        nint count;
        fixed (byte* buffer = scratch)
        {
            do
            {
                count = ReceiveFrom(Descriptor, buffer, (nuint)scratch.Length, MessageFlags, address, &length);
            } while (count < 0 && Marshal.GetLastPInvokeError() == Interrupted);
        }
        if (count < 0)
        {
            int error = Marshal.GetLastPInvokeError();
            if (WouldBlock(error)) return null;
            if (error == (OperatingSystem.IsMacOS() ? 40 : 90))
                throw new InvalidDataException("UDP datagram truncated and discarded");
            throw Failure("recvfrom", error);
        }
        authorize(0, UdpLoopbackHost.Action.Local);
        int port = ReadPeer(new ReadOnlySpan<byte>(address, AddressSize), length);
        authorize(port, UdpLoopbackHost.Action.Source);
        if (count >= scratch.Length)
            throw new InvalidDataException("UDP datagram truncated and discarded");
        return new UdpLoopbackHost.Packet(scratch.AsSpan(0, (int)count), port);
    }

    internal unsafe bool TrySend(int port, ReadOnlySpan<byte> payload)
    {
        authorize(0, UdpLoopbackHost.Action.Local);
        authorize(port, UdpLoopbackHost.Action.Send);
        Span<byte> address = stackalloc byte[AddressSize];
        LoopbackAddress(address, port);
        nint count;
        fixed (byte* target = address, buffer = payload)
        {
            do
            {
                count = SendTo(Descriptor, buffer, (nuint)payload.Length, MessageFlags, target, AddressSize);
            } while (count < 0 && Marshal.GetLastPInvokeError() == Interrupted);
        }
        if (count < 0)
        {
            int error = Marshal.GetLastPInvokeError();
            if (WouldBlock(error)) return false;
            throw Failure("sendto", error);
        }
        if (count != payload.Length) throw new IOException("partial UDP datagram send");
        return true;
    }

    private static void LoopbackAddress(Span<byte> address, int port)
    {
        address.Clear();
        if (OperatingSystem.IsMacOS())
        {
            address[0] = AddressSize;
            address[1] = Inet;
        }
        else MemoryMarshal.Write(address, (ushort)Inet);
        BinaryPrimitives.WriteUInt16BigEndian(address[2..], (ushort)port);
        address[4] = 127;
        address[7] = 1;
    }

    private static int ReadPeer(ReadOnlySpan<byte> address, uint length)
    {
        if (length != AddressSize) throw new UnauthorizedAccessException("Invalid UDP socket address");
        int family = OperatingSystem.IsMacOS() ? address[1] : MemoryMarshal.Read<ushort>(address);
        int port = BinaryPrimitives.ReadUInt16BigEndian(address[2..]);
        if (family != Inet || port == 0 || BinaryPrimitives.ReadUInt32BigEndian(address[4..]) != 0x7f000001)
            throw new UnauthorizedAccessException("UDP packet source outside loopback");
        return port;
    }

    private static bool WouldBlock(int error) => error == (OperatingSystem.IsMacOS() ? 35 : 11);
    private static int MessageFlags => OperatingSystem.IsMacOS() ? DarwinDontWait : 0;
    private static IOException Failure(string operation, int error) => new($"UDP {operation} failed with errno {error}");
    public void Dispose() => socket.Dispose();

    [LibraryImport("libc", EntryPoint = "socket", SetLastError = true)]
    private static partial int OpenSocket(int family, int type, int protocol);

    [LibraryImport("libc", EntryPoint = "ioctl", SetLastError = true)]
    private static partial int Control(int descriptor, nuint request);

    [LibraryImport("libc", EntryPoint = "bind", SetLastError = true)]
    private static unsafe partial int BindSocket(int descriptor, byte* address, uint length);

    [LibraryImport("libc", EntryPoint = "getsockname", SetLastError = true)]
    private static unsafe partial int SocketName(int descriptor, byte* address, uint* length);

    [LibraryImport("libc", EntryPoint = "recvfrom", SetLastError = true)]
    private static unsafe partial nint ReceiveFrom(int descriptor, byte* data, nuint capacity,
        int flags, byte* address, uint* length);

    [LibraryImport("libc", EntryPoint = "sendto", SetLastError = true)]
    private static unsafe partial nint SendTo(int descriptor, byte* data, nuint length,
        int flags, byte* address, uint addressLength);
}

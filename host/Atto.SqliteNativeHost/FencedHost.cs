using System.Runtime.InteropServices;
using System.Text;

namespace Atto.SqliteNativeHost;

// Trusted synchronous mutation host only. No raw pointer or guest import is exposed.
public sealed unsafe class FencedHost : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    internal readonly struct Owner(ulong tenant, ulong actor, ulong incarnation, ulong issuer)
    {
        public readonly ulong Tenant = tenant, Actor = actor, Incarnation = incarnation, Issuer = issuer;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct NativeResult
    {
        public int Status;
        public long Version, Sequence;
    }
    public readonly record struct Mutation(int Gate, int Store, long Version, long Sequence);
    public sealed class NativeFailure(int status) : Exception($"Native SQLite gate status {status}")
    {
        public int Status { get; } = status;
    }
    private static class Native
    {
        private const string Library = "atto_sqlite_host";
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        internal static extern int atto_gate_open(Owner owner, ulong gate, byte* path, nint* result);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        internal static extern int atto_gate_put(nint gate, Owner owner, byte* id, byte* digest,
            byte* key, long expected, byte* payload, nuint size, long count, long bytes, NativeResult* result);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        internal static extern int atto_gate_retire(nint gate, Owner owner);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        internal static extern int atto_gate_destroy(nint* gate, Owner owner);
    }
    private sealed class Handle(Owner owner) : SafeHandle(0, true)
    {
        public override bool IsInvalid => handle == 0;
        internal void Adopt(nint value) => SetHandle(value);
        protected override bool ReleaseHandle()
        {
            int rc = Native.atto_gate_retire(handle, owner);
            if (rc != 0 && rc != 2) return false;
            nint raw = handle;
            rc = Native.atto_gate_destroy(&raw, owner);
            if (rc != 0) return false;
            handle = 0;
            return true;
        }
    }
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static byte[] Text(string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        if (value.Length == 0 || value.Length > 4096 || value.Contains('\0'))
            throw new ArgumentException("invalid text");
        int bytes = Utf8.GetByteCount(value);
        if (bytes > 4096) throw new ArgumentException("text exceeds UTF-8 byte budget");
        byte[] output = new byte[bytes + 1];
        Utf8.GetBytes(value, output);
        return output;
    }
    private readonly Owner owner;
    private readonly Handle gate;
    private readonly object sync = new();
    private bool closed;

    public FencedHost(string path, long tenant, long actor, long incarnation, long issuer, long gateId)
    {
        if (!OperatingSystem.IsLinux() || !Environment.Is64BitProcess)
            throw new PlatformNotSupportedException("Linux 64-bit host profile only");
        if (tenant <= 0 || actor <= 0 || incarnation <= 0 || issuer <= 0 || gateId <= 0)
            throw new ArgumentOutOfRangeException(nameof(tenant), "positive owner identities required");
        byte[] p = Text(path);
        owner = new((ulong)tenant, (ulong)actor, (ulong)incarnation, (ulong)issuer);
        gate = new(owner);
        nint raw = 0;
        int rc;
        fixed (byte* pathPtr = p) rc = Native.atto_gate_open(owner, (ulong)gateId, pathPtr, &raw);
        if (rc != 0) throw new NativeFailure(rc);
        if (raw == 0) throw new InvalidOperationException("native gate returned no handle");
        gate.Adopt(raw);
    }

    public Mutation Put(string id, byte[] digest, string key, long expected, byte[] payload, long count, long bytes)
    {
        lock (sync)
        {
            ObjectDisposedException.ThrowIf(closed, this);
            ArgumentNullException.ThrowIfNull(digest);
            ArgumentNullException.ThrowIfNull(payload);
            if (digest.Length != 32 || payload.Length > (1 << 20) || expected < 0 || expected == long.MaxValue || count <= 0 || bytes <= 0)
                throw new ArgumentException("invalid mutation bounds");
            byte[] i = Text(id), k = Text(key);
            // The caller must not mutate its input arrays concurrently with copying.
            byte[] d = (byte[])digest.Clone(), b = (byte[])payload.Clone();
            NativeResult result = new() { Status = 7, Version = 0, Sequence = 0 };
            bool added = false;
            try
            {
                gate.DangerousAddRef(ref added);
                fixed (byte* ip = i, dp = d, kp = k, bp = b)
                {
                    int rc = Native.atto_gate_put(gate.DangerousGetHandle(), owner, ip, dp, kp,
                        expected, bp, (nuint)b.Length, count, bytes, &result);
                    return new(rc, result.Status, result.Version, result.Sequence);
                }
            }
            finally { if (added) gate.DangerousRelease(); }
        }
    }
    // No transport APIs are exposed, so the SafeHandle cannot own an in-flight request.
    public void Dispose()
    {
        lock (sync)
        {
            if (closed) return;
            closed = true;
            gate.Dispose();
        }
    }
}

using System.Runtime.InteropServices;

namespace Atto.Net.Tenancy;

/// <summary>
/// Which web servers may be called. Each is null for none, or a list as in "example.com,*.example.org:443,[2001:db8::1]:80".
/// Deny wins over allow. "*" and names reach only public addresses: one of this machine or of a private network has to be
/// allowed by address as well, or as "localhost", in every scope of the grant.
/// </summary>
public sealed record HttpScopes
{
    public string? Allow { get; init; }
    public string? Deny { get; init; }
}

/// <summary>
/// The web servers that one tenant can call. Each of the six scopes has to allow a call, and none may deny it. They are those
/// of <see cref="FileGrant"/>.
/// </summary>
public sealed record HttpGrant
{
    /// <param name="scopes">All six, until they are set one by one.</param>
    public HttpGrant(HttpScopes scopes)
    {
        ArgumentNullException.ThrowIfNull(scopes);
        Host = Artifact = Launch = Tenant = Actor = Delegation = scopes;
    }

    public HttpScopes Host { get; init; }
    public HttpScopes Artifact { get; init; }
    public HttpScopes Launch { get; init; }
    public HttpScopes Tenant { get; init; }
    public HttpScopes Actor { get; init; }
    public HttpScopes Delegation { get; init; }
    /// <summary>Calls at once. One more fails.</summary>
    public int MaxOpen { get; init; } = 4;
    /// <summary>For a whole call.</summary>
    public TimeSpan Timeout { get; init; } = TimeSpan.FromSeconds(10);
    /// <summary>Of an answer. Never more than 1 MiB.</summary>
    public long MaxBodyBytes { get; init; } = 1 << 20;
}

/// <summary>
/// Calls web servers for tenants. Keep it for as long as they need it: disposing it ends the calls that are under way, and
/// after that nobody answers them. TenantVmHttp.hpp in atto-source.llvm says which messages an actor needs for this.
/// </summary>
public sealed class TenantHttp : IDisposable
{
    private readonly HttpHandle _handle;

    /// <param name="lookups">So many names can be looked up at once, for all tenants.</param>
    /// <param name="caFile">The certificates to trust, in PEM, in place of the system's.</param>
    /// <exception cref="ValueRefusedException">There are no certificates in that file.</exception>
    public unsafe TenantHttp(TenantVMHost host, int lookups, string? caFile = null)
    {
        ArgumentNullException.ThrowIfNull(host);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(lookups);
        ServiceGrant.RefuseNul(caFile);
        byte* why = stackalloc byte[ServiceGrant.ReasonCapacity];
        _handle = new HttpHandle(host.Handle);
        if (_handle.Own(TenantVMCore.HttpNew(host.Handle, (uint)lookups, caFile, why, ServiceGrant.ReasonCapacity))) return;
        _handle.Dispose();
        string reason = Marshal.PtrToStringUTF8((nint)why)!;
        throw reason.Length != 0 ? new ValueRefusedException(reason) : new InvalidOperationException("the HTTP service could not start");
    }

    /// <summary>Whether the core was built with TLS. Without it, every https call fails.</summary>
    public bool HasTls => TenantVMCore.HttpHasTls() != 0;

    /// <summary>Starts an actor of that kind in the tenant, as <see cref="TenantFiles.Open"/> does.</summary>
    /// <exception cref="ValueRefusedException">The grant is not valid, or that kind takes no HTTP calls.</exception>
    /// <exception cref="TenantVMException">The core refused, for example because the tenant has ended.</exception>
    public unsafe TenantActor Open(TenantVM vm, int kind, ActorTypes types, HttpGrant grant)
    {
        ArgumentNullException.ThrowIfNull(vm);
        ArgumentNullException.ThrowIfNull(types);
        ArgumentNullException.ThrowIfNull(grant);
        ArgumentOutOfRangeException.ThrowIfNegative(kind);
        uint timeout = (uint)Math.Clamp(grant.Timeout.TotalMilliseconds, 0, uint.MaxValue);
        if (grant.MaxOpen <= 0 || timeout == 0 || grant.MaxBodyBytes <= 0) throw new ValueRefusedException("the grant allows no call at all");
        HttpScopes[] ceilings = [grant.Host, grant.Artifact, grant.Launch, grant.Tenant, grant.Actor, grant.Delegation];
        string?[] texts = [.. ceilings.SelectMany(s => new[] { s.Allow, s.Deny })];
        // OresVmCHttpGrant: max_open and timeout_ms have 32 bits each.
        ulong[] numbers = [(uint)grant.MaxOpen | (ulong)timeout << 32, (ulong)grant.MaxBodyBytes];
        return ServiceGrant.Open(vm, texts, numbers, (nint* native, out TenantVMStatus status, byte* why, uint capacity) =>
            TenantVMCore.HttpOpen(_handle, vm.Handle, (uint)kind, types.Handle, native, out status, why, capacity));
    }

    /// <summary>Ends the calls that are under way, and then answers nobody any more.</summary>
    public void Dispose() => _handle.Dispose();
}

internal sealed class HttpHandle(HostHandle host) : CoreHandle(host)
{
    protected override void Free() => TenantVMCore.HttpFree(handle);
}

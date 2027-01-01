namespace Atto.Net.Tenancy;

/// <summary>
/// What may be read and written. Each is null for nothing, "*" for everything beneath the root, or a folder or file
/// beneath it, as in "data/in". Deny wins over allow, and ignores case. On macOS a deny has to be ASCII, and while one
/// applies, every path that is not ASCII is refused.
/// </summary>
public sealed record FileScopes
{
    public string? AllowRead { get; init; }
    public string? AllowWrite { get; init; }
    public string? DenyRead { get; init; }
    public string? DenyWrite { get; init; }
}

/// <summary>The files that one tenant can reach. Each of the six scopes has to allow an operation, and none may deny it.</summary>
public sealed record FileGrant
{
    /// <param name="root">An absolute path, and no symbolic link. The tenant's paths are relative to it, and cannot leave it.</param>
    /// <param name="scopes">All six, until they are set one by one.</param>
    public FileGrant(string root, FileScopes scopes)
    {
        ArgumentNullException.ThrowIfNull(root);
        ArgumentNullException.ThrowIfNull(scopes);
        Root = root;
        Host = Artifact = Launch = Tenant = Actor = Delegation = scopes;
    }

    public string Root { get; init; }
    /// <summary>What this process allows any tenant.</summary>
    public FileScopes Host { get; init; }
    /// <summary>What the guest was built for.</summary>
    public FileScopes Artifact { get; init; }
    /// <summary>What this launch asks for.</summary>
    public FileScopes Launch { get; init; }
    public FileScopes Tenant { get; init; }
    public FileScopes Actor { get; init; }
    /// <summary>What the actor was lent by whoever started it.</summary>
    public FileScopes Delegation { get; init; }
    /// <summary>In all, so that a tenant cannot fill the disk.</summary>
    public ulong MaxWrittenBytes { get; init; } = 64 << 20;
}

/// <summary>
/// Reads and writes files for tenants. Keep it for as long as they need it: after it is disposed, nobody answers them, and a
/// tenant that still has a request open never ends by <see cref="TenantVM.BeginShutdown"/>. TenantVmFiles.hpp in
/// atto-source.llvm says which messages an actor needs for this.
/// </summary>
public sealed class TenantFiles : IDisposable
{
    private readonly FilesHandle _handle;

    /// <param name="threads">They do the work for all tenants. Each tenant gets one of them at most for each grant.</param>
    public TenantFiles(TenantVMHost host, int threads)
    {
        ArgumentNullException.ThrowIfNull(host);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(threads);
        _handle = new FilesHandle(host.Handle);
        if (_handle.Own(TenantVMCore.FilesNew(host.Handle, (uint)threads))) return;
        _handle.Dispose();
        throw new InvalidOperationException("the file service could not start");
    }

    /// <summary>
    /// Starts an actor of that kind in the tenant. None of its guest code runs: this service answers its messages. Nothing in
    /// the tenant can use it until an actor is told about it, with the methods of <see cref="ActorTypes"/> that take a list of
    /// actors. <see cref="TenantActor.Stop"/> takes the grant back.
    /// </summary>
    /// <exception cref="ValueRefusedException">The grant is not valid, or that kind takes no requests for files.</exception>
    /// <exception cref="TenantVMException">The core refused, for example because the tenant has ended.</exception>
    public unsafe TenantActor Open(TenantVM vm, int kind, ActorTypes types, FileGrant grant)
    {
        ArgumentNullException.ThrowIfNull(vm);
        ArgumentNullException.ThrowIfNull(types);
        ArgumentNullException.ThrowIfNull(grant);
        ArgumentOutOfRangeException.ThrowIfNegative(kind);
        FileScopes[] ceilings = [grant.Host, grant.Artifact, grant.Launch, grant.Tenant, grant.Actor, grant.Delegation];
        string?[] texts = [grant.Root, .. ceilings.SelectMany(s => new[] { s.AllowRead, s.AllowWrite, s.DenyRead, s.DenyWrite })];
        return ServiceGrant.Open(vm, texts, [grant.MaxWrittenBytes], (nint* native, out TenantVMStatus status, byte* why, uint capacity) =>
            TenantVMCore.FilesOpen(_handle, vm.Handle, (uint)kind, types.Handle, native, out status, why, capacity));
    }

    /// <summary>Waits for what is being read or written, and then answers nobody any more.</summary>
    public void Dispose() => _handle.Dispose();
}

internal sealed class FilesHandle(HostHandle host) : CoreHandle(host)
{
    protected override void Free() => TenantVMCore.FilesFree(handle);
}

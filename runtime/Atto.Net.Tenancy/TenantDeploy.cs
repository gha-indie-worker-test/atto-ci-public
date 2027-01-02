using System.Runtime.InteropServices;

namespace Atto.Net.Tenancy;

/// <summary>Where the atto-deploy command finds this process: give either a service or a socket. Only this user can connect.</summary>
public sealed record DeployOptions
{
    /// <summary>A name, for atto-deploy --service NAME. Several processes can have the same one.</summary>
    public string? Service { get; init; }
    /// <summary>A socket with this absolute path, in a directory that only this user can enter.</summary>
    public string? Socket { get; init; }
    /// <summary>A directory for promoted versions. Without it, the next process starts on its built-in ones.</summary>
    public string? Store { get; init; }
    /// <summary>
    /// With a store: names the build of this process, such as its commit. What was promoted in one build is not used in another.
    /// </summary>
    public string? Build { get; init; }
}

/// <summary>
/// atto deploy for tenants: an operator gives running tenants another guest library, step by step, and back again if it fails.
/// docs/ATTO_DEPLOY_CONTROL_V1.md in atto-source.llvm says what the operator can do. Which tenants try a version follows from
/// the version and the tenant's name, so it is the same in every process.
/// </summary>
public sealed class TenantDeploy : IDisposable
{
    private readonly DeployHandle _handle;

    /// <exception cref="ValueRefusedException">The endpoint or the store cannot be used. The message says why.</exception>
    public unsafe TenantDeploy(TenantVMHost host, DeployOptions options)
    {
        ArgumentNullException.ThrowIfNull(host);
        ArgumentNullException.ThrowIfNull(options);
        string?[] texts = [options.Socket, options.Service, options.Store, options.Build]; // AttoVmCDeployOptions
        ServiceGrant.RefuseNul(texts);
        byte* why = stackalloc byte[ServiceGrant.ReasonCapacity];
        nint* native = stackalloc nint[texts.Length];
        new Span<nint>(native, texts.Length).Clear();
        _handle = new DeployHandle(host.Handle);
        try
        {
            for (int i = 0; i < texts.Length; ++i) native[i] = Marshal.StringToCoTaskMemUTF8(texts[i]);
            if (!_handle.Own(TenantVMCore.DeployNew(host.Handle, native, out TenantVMStatus status, why, ServiceGrant.ReasonCapacity)))
                throw Refused(why, "cannot open the deploy endpoint", status);
        }
        catch
        {
            _handle.Dispose();
            throw;
        }
        finally
        {
            for (int i = 0; i < texts.Length; ++i) Marshal.FreeCoTaskMem(native[i]);
        }
    }

    /// <summary>
    /// A program that tenants run, under the name that the operator gives as --cohort. Call this before its first tenant. With
    /// a store, its tenants start on the version that was promoted last.
    /// </summary>
    /// <returns>
    /// Null, or why that version cannot be used. Then its tenants start on <paramref name="builtIn"/>, so this is a warning for
    /// the log.
    /// </returns>
    /// <exception cref="ValueRefusedException">The name or the program cannot be used. The message says why.</exception>
    public unsafe string? Offer(string name, TenantGuest builtIn)
    {
        ArgumentException.ThrowIfNullOrEmpty(name);
        ArgumentNullException.ThrowIfNull(builtIn);
        ServiceGrant.RefuseNul(name);
        byte* why = stackalloc byte[ServiceGrant.ReasonCapacity];
        TenantVMStatus status = TenantVMCore.DeployOffer(_handle, name, builtIn.Handle, why, ServiceGrant.ReasonCapacity);
        if (status != TenantVMStatus.Ok) throw Refused(why, $"cannot offer {name}", status);
        return *why == 0 ? null : Marshal.PtrToStringUTF8((nint)why);
    }

    /// <summary>
    /// As <see cref="TenantVMHost.Open(string, TenantGuest, TenantLimits)"/>, with the version of that program that this tenant
    /// should run now. Do not use <see cref="TenantVM.Upgrade"/> on it.
    /// </summary>
    /// <exception cref="TenantVMException">The core refused, for example because the tenant is already open.</exception>
    public TenantVM Open(string program, string tenantId, TenantLimits limits)
    {
        ArgumentException.ThrowIfNullOrEmpty(program);
        ArgumentException.ThrowIfNullOrEmpty(tenantId);
        ServiceGrant.RefuseNul(program, tenantId);
        var vm = new VmHandle(_handle.Root);
        if (vm.Own(TenantVMCore.DeployOpen(_handle, program, tenantId, limits, out TenantVMStatus status))) return new TenantVM(vm);
        vm.Dispose();
        throw new TenantVMException($"cannot open tenant {tenantId} of {program}", status);
    }

    /// <summary>
    /// Answers one request of the operator, if it comes in that time, and goes on with what is under way. So call it again and
    /// again, from a thread that does nothing else. A tenant with long turns can hold it up for two seconds.
    /// </summary>
    /// <returns>False if the socket failed.</returns>
    public bool Poll(TimeSpan timeout)
    {
        double milliseconds = timeout.TotalMilliseconds;
        if (milliseconds is < 0 or > int.MaxValue) throw new ArgumentOutOfRangeException(nameof(timeout));
        return TenantVMCore.DeployPoll(_handle, (uint)milliseconds) >= 0;
    }

    /// <summary>
    /// With a store: this process is healthy. After three starts without this, promoted versions are not used any more.
    /// </summary>
    /// <returns>False if that could not be written down, or there is no store.</returns>
    public bool Started() => TenantVMCore.DeployStarted(_handle) == TenantVMStatus.Ok;

    /// <summary>Removes the socket, as soon as no thread is in <see cref="Poll"/>. The tenants go on.</summary>
    public void Dispose() => _handle.Dispose();

    private static unsafe Exception Refused(byte* why, string action, TenantVMStatus status) =>
        *why != 0 ? new ValueRefusedException(Marshal.PtrToStringUTF8((nint)why)!) : new TenantVMException(action, status);
}

internal sealed class DeployHandle(HostHandle host) : CoreHandle(host)
{
    protected override void Free() => TenantVMCore.DeployFree(handle);
}

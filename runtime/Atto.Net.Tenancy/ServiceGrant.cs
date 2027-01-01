using System.Runtime.InteropServices;

namespace Atto.Net.Tenancy;

/// <summary>What the grants of all services have in common: in C they are pointers to texts, and then numbers.</summary>
internal static unsafe class ServiceGrant
{
    internal const int ReasonCapacity = 512;
    internal delegate nint Opening(nint* grant, out TenantVMStatus status, byte* why, uint capacity);

    // C would cut a text at a NUL, and then it would allow something else.
    internal static void RefuseNul(params ReadOnlySpan<string?> texts)
    {
        foreach (string? text in texts)
            if (text is not null && text.Contains('\0')) throw new ValueRefusedException("a text holds a NUL");
    }

    /// <param name="numbers">64 bits each, so that two of 32 bits are one here. The core needs a little-endian 64-bit machine.</param>
    internal static TenantActor Open(TenantVM vm, string?[] texts, ReadOnlySpan<ulong> numbers, Opening open)
    {
        RefuseNul(texts);
        nint* native = stackalloc nint[texts.Length + numbers.Length];
        new Span<nint>(native, texts.Length).Clear();
        numbers.CopyTo(new Span<ulong>(native + texts.Length, numbers.Length));
        byte* why = stackalloc byte[ReasonCapacity];
        var actor = new ActorHandle(vm.Handle);
        try
        {
            for (int i = 0; i < texts.Length; ++i) native[i] = Marshal.StringToCoTaskMemUTF8(texts[i]);
            if (actor.Own(open(native, out TenantVMStatus status, why, ReasonCapacity))) return new TenantActor(actor);
            string reason = Marshal.PtrToStringUTF8((nint)why)!;
            throw reason.Length != 0 ? new ValueRefusedException(reason) : new TenantVMException("cannot open the service", status);
        }
        catch
        {
            actor.Dispose();
            throw;
        }
        finally
        {
            for (int i = 0; i < texts.Length; ++i) Marshal.FreeCoTaskMem(native[i]);
        }
    }
}

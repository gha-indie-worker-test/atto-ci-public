using System.Runtime.InteropServices;
using System.Text;

namespace Atto.Net.Tenancy;

/// <summary>
/// A value that is not of its type, a reply that is no frame, an actors.json that does not fit its library, or a file grant
/// that is not valid.
/// </summary>
public sealed class ValueRefusedException(string reason) : FormatException(reason);

/// <summary>
/// The types of a guest's messages, from the actors.json next to its library. Turns JSON into messages and replies into
/// JSON. The core does this, so a value looks the same from every host language. An enum is "Case" or
/// {"Case": {its fields}}, an Option "None" or {"Some": value}, and a class an object with all its fields. An int can be
/// longer than what a double holds. An ActorRef has no JSON, except {"ActorRef": n} in the methods that take a list of
/// actors. Every member may be used from any thread.
/// </summary>
public sealed class ActorTypes : IDisposable
{
    // A half of a character would otherwise turn into another character without a word.
    private static readonly UTF8Encoding Utf8 = new(false, throwOnInvalidBytes: true);
    private readonly TypesHandle _handle = new();
    internal TypesHandle Handle => _handle;

    internal unsafe ActorTypes(string actorsJson, string sha256)
    {
        byte[] json = Encode(actorsJson);
        try
        {
            Output((to, capacity) =>
            {
                fixed (byte* from = json, into = to)
                {
                    int result = TenantVMCore.TypesRead(from, (ulong)json.Length, sha256, out nint types, into, capacity, out ulong length);
                    if (types != 0) _handle.Own(types);
                    return (result, length);
                }
            });
        }
        catch
        {
            _handle.Dispose();
            throw;
        }
    }

    /// <summary>A message for an actor of that kind.</summary>
    /// <param name="type">
    /// A class, an enum, or a type as in actors.json. Without it the value has to fit exactly one type that the actor receives.
    /// </param>
    /// <exception cref="ValueRefusedException">The message says what does not fit.</exception>
    public unsafe byte[] Message(int kind, string json, string? type = null)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(kind);
        if (type is not null && type.Contains('\0')) throw new ArgumentException("must not contain NUL", nameof(type));
        byte[] value = Encode(json);
        return Output((to, capacity) =>
        {
            fixed (byte* from = value, into = to)
                return (TenantVMCore.ToFrame(_handle, (uint)kind, type, from, (ulong)value.Length, into, capacity, out ulong length), length);
        });
    }

    /// <summary>The arguments of an actor, as a JSON array. They are its first message, if it has any.</summary>
    /// <exception cref="ValueRefusedException">The message says what does not fit.</exception>
    public byte[] Arguments(int kind, string json) => Message(kind, json, "init");

    /// <summary>
    /// A message in which {"ActorRef": n} stands for <c>actors[n]</c>, which must be of the right kind, and in the tenant that
    /// the message goes to. This lets the receiver send to that actor, so never pass JSON from someone else.
    /// </summary>
    /// <inheritdoc cref="Message(int, string, string?)"/>
    public unsafe byte[] Message(int kind, string json, IReadOnlyList<TenantActor> actors, string? type = null)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(kind);
        ArgumentNullException.ThrowIfNull(actors);
        if (type is not null && type.Contains('\0')) throw new ArgumentException("must not contain NUL", nameof(type));
        byte[] value = Encode(json);
        nint[] raw = new nint[actors.Count];
        int held = 0;
        try
        {
            for (; held < raw.Length; ++held)
            {
                bool added = false;
                actors[held].Handle.DangerousAddRef(ref added);
                raw[held] = actors[held].Handle.DangerousGetHandle();
            }
            return Output((to, capacity) =>
            {
                fixed (byte* from = value, into = to)
                fixed (nint* list = raw)
                    return (TenantVMCore.ToFrameWith(_handle, (uint)kind, type, from, (ulong)value.Length, list, (uint)raw.Length,
                        into, capacity, out ulong length), length);
            });
        }
        finally
        {
            while (held > 0) actors[--held].Handle.DangerousRelease();
        }
    }

    /// <summary>The arguments of an actor, which can name other actors.</summary>
    /// <inheritdoc cref="Message(int, string, IReadOnlyList{TenantActor}, string?)"/>
    public byte[] Arguments(int kind, string json, IReadOnlyList<TenantActor> actors) => Message(kind, json, actors, "init");

    /// <summary>What an actor of that kind replied. An actor that answers nothing has empty replies, and they have no JSON.</summary>
    /// <exception cref="ValueRefusedException">The actor did not reply in the way that its types say.</exception>
    public unsafe string Reply(int kind, byte[] reply)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(kind);
        ArgumentNullException.ThrowIfNull(reply);
        return Utf8.GetString(Output((to, capacity) =>
        {
            fixed (byte* from = reply, into = to)
                return (TenantVMCore.FromFrame(_handle, (uint)kind, from, (ulong)reply.Length, into, capacity, out ulong length), length);
        }));
    }

    public void Dispose() => _handle.Dispose();

    private static byte[] Encode(string json)
    {
        ArgumentNullException.ThrowIfNull(json);
        try { return Utf8.GetBytes(json); }
        catch (EncoderFallbackException) { throw new ValueRefusedException("the JSON holds half of a character"); }
    }

    // Calls the core, with more room if its output did not fit.
    private static byte[] Output(Func<byte[], ulong, (int Result, ulong Length)> call)
    {
        const int Ok = 0, TooLong = 2;
        byte[] output = new byte[1024];
        while (true)
        {
            (int result, ulong length) = call(output, (ulong)output.Length);
            if (result == TooLong)
            {
                output = new byte[checked((int)length)];
                continue;
            }
            byte[] made = output[..(int)length];
            return result == Ok ? made : throw new ValueRefusedException(Encoding.UTF8.GetString(made));
        }
    }

    internal sealed class TypesHandle() : SafeHandle(0, ownsHandle: true)
    {
        internal void Own(nint value) => SetHandle(value);
        public override bool IsInvalid => handle == 0;
        protected override bool ReleaseHandle()
        {
            TenantVMCore.TypesFree(handle);
            return true;
        }
    }
}

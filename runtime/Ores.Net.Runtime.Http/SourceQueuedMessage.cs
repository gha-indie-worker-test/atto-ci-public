using System.Globalization;
using System.Runtime.InteropServices;

namespace Ores.Net.Runtime.Http;

/// <summary>A message value that can be written as text and read back.</summary>
public interface ISourceMessageValue
{
    internal SourceMessageCodec Codec { get; }
}

internal abstract class SourceMessageCodec
{
    internal abstract string Encode(object value);
    internal abstract object Decode(string text);
    internal abstract string Definition { get; }

    private SourceEnumVariants? _variants;
    /// <summary>Null unless the message is an enum.</summary>
    internal SourceEnumVariants? Variants => _variants ??= SourceEnumVariants.Of(Definition);

    // The text of an enum value is the position of its variant and that variant's payload.
    internal virtual int Variant(ReadOnlySpan<char> text) => throw new NotSupportedException();
    internal virtual string Payload(string text) => throw new NotSupportedException();
    internal virtual string OfVariant(int variant, string payload) => throw new NotSupportedException();
}

internal sealed class SourceTextCodec : SourceMessageCodec
{
    internal static readonly SourceTextCodec Instance = new();
    internal override string Encode(object value) => (string)value;
    internal override object Decode(string text) => text;
    internal override string Definition => "String";
}

/// <summary>A double travels as its 64 bits, so NaN and -0.0 arrive unchanged.</summary>
internal sealed class SourceDoubleCodec : SourceMessageCodec
{
    internal static readonly SourceDoubleCodec Instance = new();
    internal override string Encode(object value) => BitConverter.DoubleToInt64Bits((double)value).ToString(CultureInfo.InvariantCulture);
    internal override object Decode(string text) => BitConverter.Int64BitsToDouble(long.Parse(text, CultureInfo.InvariantCulture));
    internal override string Definition => "double";
}

internal sealed class SourceTagCodec<T> : SourceMessageCodec where T : ISourceFrameTag<T>
{
    internal static readonly SourceTagCodec<T> Instance = new();
    internal override string Encode(object value) => ((T)value).Tag.ToString(CultureInfo.InvariantCulture);
    internal override object Decode(string text) => T.FromTag(long.Parse(text, CultureInfo.InvariantCulture));
    internal override string Definition => T.Definition;
    internal override int Variant(ReadOnlySpan<char> text) => int.Parse(text, CultureInfo.InvariantCulture);
    internal override string Payload(string text) => "";
    internal override string OfVariant(int variant, string payload) => variant.ToString(CultureInfo.InvariantCulture);
}

internal sealed class SourceCellsCodec<T> : SourceMessageCodec where T : ISourceFrameCells<T>
{
    internal static readonly SourceCellsCodec<T> Instance = new();
    internal override string Encode(object value) => ((T)value).Encode();
    internal override object Decode(string text) => T.Decode(text);
    internal override string Definition => T.Definition;

    private const int Cell = sizeof(long) / sizeof(char);
    internal override int Variant(ReadOnlySpan<char> text) => checked((int)MemoryMarshal.Read<long>(MemoryMarshal.AsBytes(text[..Cell])));
    internal override string Payload(string text) => text[Cell..];
    internal override string OfVariant(int variant, string payload)
    {
        long cell = variant;
        return string.Concat(MemoryMarshal.Cast<long, char>(new ReadOnlySpan<long>(in cell)), payload);
    }
}

/// <summary>A String, enum or class message that waits for its receiver. It is in
/// native memory of its own: only the receiver's turns may touch the
/// receiver's heap. The runtime's native budget is charged for it.</summary>
internal sealed unsafe class SourceQueuedMessage
{
    private readonly SourceMessageCodec _codec;
    private readonly ActorArenaBudget.Reservation? _charge;
    private readonly int _length;
    private void* _text;

    private SourceQueuedMessage(SourceMessageCodec codec, string text, ActorRuntime runtime)
    {
        _codec = codec;
        _length = text.Length;
        if (_length == 0) return;
        _charge = runtime.ReserveNative(checked(_length * sizeof(char)));
        try { _text = NativeMemory.Alloc((nuint)_length, sizeof(char)); }
        catch { _charge.AcknowledgeReclaim(); throw; }
        text.CopyTo(new Span<char>(_text, _length));
    }

    internal static SourceMessageCodec? CodecOf(object message) =>
        message is string ? SourceTextCodec.Instance : message is double ? SourceDoubleCodec.Instance : (message as ISourceMessageValue)?.Codec;

    internal static SourceQueuedMessage Store(string text, SourceMessageCodec codec, ActorRuntime runtime) =>
        new(codec, text, runtime);

    internal bool ReadableBy(SourceActorVersion receiver) => receiver.Reads(_codec, new ReadOnlySpan<char>(_text, _length));

    /// <summary>The value, in memory of the receiver's own and as the type of
    /// the code it runs now. Ends the wait.</summary>
    internal object Take(SourceActorVersion? receiver)
    {
        try
        {
            string text = _length == 0 ? "" : new string((char*)_text, 0, _length);
            if (receiver is null) return _codec.Decode(text);
            if (receiver.CodecFor(_codec, text, out int variant) is not { } codec)
                throw new InvalidOperationException("Actor mail has a type that its receiver cannot read");
            return codec.Decode(variant < 0 ? text : codec.OfVariant(variant, _codec.Payload(text)));
        }
        finally { Free(); }
    }

    /// <summary>Overwrites and frees the memory, once.</summary>
    internal void Free()
    {
        if (_text is null) return;
        NativeMemory.Clear(_text, (nuint)_length * sizeof(char));
        NativeMemory.Free(_text);
        _text = null;
        _charge!.AcknowledgeReclaim();
        GC.SuppressFinalize(this);
    }

    ~SourceQueuedMessage() => Free();
}

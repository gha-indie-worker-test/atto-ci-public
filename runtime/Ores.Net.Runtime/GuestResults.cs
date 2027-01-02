namespace Ores.Net.Runtime;

/// <summary>The owned Error value passed between generated guest callables.</summary>
public class GuestError
{
    /// <summary>For the error classes of a program, which generated code declares.</summary>
    protected GuestError(string name, string message) : this(name, message, null) { }
    internal GuestError(string name, string message, GuestError? originalError = null, string? originalText = null)
    { Name = name; Message = message; OriginalError = originalError; OriginalText = originalText; }
    // The closed CIL ABI admits only Error and String error payloads.
    // Retain the original object, not a formatted or reconstructed copy.
    internal GuestError? OriginalError { get; }
    internal string? OriginalText { get; }
    public string Name { get; }
    public string Message { get; }

    /// <summary>Everything this value says: name and message, then the same of
    /// the error it was made from, and so on. An odd last part is the String
    /// that the last one was made from.</summary>
    public string[] Parts()
    {
        var parts = new List<string>();
        for (GuestError? error = this; error is not null; error = error.OriginalError)
        {
            parts.Add(error.Name);
            parts.Add(error.Message);
            if (error.OriginalError is null && error.OriginalText is { } text) parts.Add(text);
        }
        return [.. parts];
    }

    public static GuestError OfParts(string[] parts)
    {
        ArgumentNullException.ThrowIfNull(parts);
        GuestError? error = null;
        string? text = parts.Length % 2 == 1 ? parts[^1] : null;
        for (int at = parts.Length / 2 * 2 - 2; at >= 0; at -= 2)
        {
            error = new(parts[at], parts[at + 1], error, text);
            text = null;
        }
        return error ?? throw new ArgumentException("an error has a name and a message", nameof(parts));
    }
}

public abstract class GuestSignal : Exception
{
    protected GuestSignal(GuestError error) : base(error.Message) => Error = error;
    public GuestError Error { get; }
}

public sealed class GuestThrowSignal : GuestSignal
{
    internal GuestThrowSignal(GuestError error) : base(error) { }
}

public sealed class GuestPanicSignal : GuestSignal
{
    internal GuestPanicSignal(GuestError error) : base(error) { }
}

public sealed class GuestRaiseSignal : GuestSignal
{
    internal GuestRaiseSignal(GuestError error) : base(error) { }
}

// The CFG types distinguish the two closed Result shapes. Both use the same
// CIL representation and retain the same Error object when forwarded.
public readonly struct GuestResultI64
{
    internal GuestResultI64(long value, bool optionPresent, GuestError? error, string? textError = null)
    { Value = value; OptionPresent = optionPresent; Error = error; TextError = textError; }
    internal long Value { get; }
    internal bool OptionPresent { get; }
    internal GuestError? Error { get; }
    internal string? TextError { get; }
}

/// <summary>The error that left the block of a `finally`, and what a second one does.
/// It takes the place of the first. But a raise stays when the second is only thrown,
/// and nothing takes the place of a panic.</summary>
public struct GuestFinally
{
    private Exception? _first;
    /// <summary>Sees what leaves the block, and always lets it pass.</summary>
    public bool Note(Exception failure) { _first = failure; return false; }
    /// <summary>Whether something else than the error of the `finally` goes on.</summary>
    public readonly bool Changes(Exception second) => _first is not null && GuestResults.IsOrdinary(second) &&
        (!GuestResults.IsOrdinary(_first) || _first is GuestRaiseSignal && second is not GuestRaiseSignal);
    public readonly Exception Outcome(Exception second) => _first ?? second;
    /// <summary>Whether both are errors of the source.</summary>
    public readonly bool Both(Exception second) => _first is not null && GuestResults.IsOrdinary(_first) && GuestResults.IsOrdinary(second);
}

public static class GuestResults
{
    public static GuestError CreateError(string message) => new("Error", message);
    public static GuestError CreateError(string message, string name) => new(name, message);
    /// <summary>The error in what a guest catch clause takes: a thrown value or a failed checked operation.</summary>
    public static GuestError Caught(Exception failure) => failure switch
    {
        GuestSignal signal => signal.Error,
        OverflowException => FromOverflow().Error!,
        DivideByZeroException => FromDivisionByZero().Error!,
        _ => throw new ArgumentException("not an ordinary guest throw", nameof(failure)),
    };
    /// <summary>Whether this is an error of the source: thrown, raised or of a checked operation.</summary>
    public static bool IsOrdinary(Exception failure) => failure is GuestThrowSignal or GuestRaiseSignal or OverflowException or DivideByZeroException;
    /// <summary>What an error becomes that leaves a `defer`. Nothing can catch it there.</summary>
    public static Exception Escaped(Exception failure) => Panic(Caught(failure));
    public static Exception Throw(GuestError error) => new GuestThrowSignal(error);
    public static Exception Panic(GuestError error) => new GuestPanicSignal(error);
    public static Exception Raise(GuestError error) => new GuestRaiseSignal(error);

    public static GuestResultI64 Ok(long value) => new(value, false, null);
    public static GuestResultI64 OkOption(bool hasValue, long value) => new(value, hasValue, null);
    // Direct outer Option trap success only. Absence is data, never a throw.
    // No numeric public Error ABI is assigned; each escaping None gets its
    // own nominal Error object. Some carries the original scalar bits.
    public static GuestResultI64 NormalizeTrapOption(bool hasValue, long value) =>
        hasValue ? Ok(value) : Err(new GuestError("OptionAbsentError", "optional success is absent"));
    public static GuestResultI64 Err(GuestError error) => new(0, false, error);
    public static GuestResultI64 ErrText(string error) => new(0, false, null, error);
    public static GuestResultI64 FromThrow(GuestThrowSignal signal) => Err(signal.Error);
    public static GuestResultI64 FromOverflow() =>
        Err(new GuestError("ArithmeticOverflowError", "integer arithmetic overflow"));
    public static GuestResultI64 FromDivisionByZero() =>
        Err(new GuestError("DivisionByZeroError", "integer division by zero"));

    public static bool IsOk(GuestResultI64 value) => value.Error is null && value.TextError is null;
    public static bool IsErr(GuestResultI64 value) => !IsOk(value);
    public static long Unwrap(GuestResultI64 value) => IsOk(value) ? value.Value
        : throw ResultUnwrapFailure(value);
    public static bool UnwrapOptionTag(GuestResultI64 value) => IsOk(value) ? value.OptionPresent
        : throw ResultUnwrapFailure(value);
    public static long UnwrapOr(GuestResultI64 value, long fallback) => IsOk(value) ? value.Value : fallback;
    public static GuestError UnwrapErr(GuestResultI64 value) => value.Error
        ?? throw new GuestPanicSignal(CreateError("called Result::unwrap_err() on Ok"));
    public static string UnwrapTextErr(GuestResultI64 value) => value.TextError
        ?? throw new GuestPanicSignal(CreateError("called Result::unwrap_err() on Ok"));
    public static bool TextEquals(string left, string right) => string.Equals(left, right, StringComparison.Ordinal);
    public static string ConcatText(string left, string right) => string.Concat(left, right);
    public static string ReplaceLiteralText(string text, string needle, string replacement) =>
        text.Replace(needle, replacement, StringComparison.Ordinal);
    public static long UnwrapOption(bool present, long value) => present ? value
        : throw new GuestThrowSignal(new GuestError("OptionUnwrapError", "called Option::unwrap() on None"));
    private static GuestThrowSignal ResultUnwrapFailure(GuestResultI64 value) =>
        new(new GuestError("ResultUnwrapError", "called Result::unwrap() on Err", value.Error, value.TextError));
    public static bool IsErrorType(GuestError error, string name) => name == "Error" || error.Name == name;
    public static bool ErrorHasMessage(GuestError error, string message) =>
        string.Equals(error.Message, message, StringComparison.Ordinal);
}

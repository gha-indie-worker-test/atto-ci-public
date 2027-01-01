using System.Globalization;
using System.Text;
using Ores.Net.Runtime;

namespace Ores.Net.Compiler;

/// <summary>Closed proof: root main, one capture-free int producer, one observer, one await.</summary>
public sealed class VerifiedTaskI64Program
{
    public VerifiedIrFunction Producer { get; }
    public int CooperativeHandoffs { get; }
    public int TimerHandoffs { get; }
    // Null represents an immediately runnable cooperative handoff, while
    // zero is a timer request that still crosses a dispatch boundary.
    internal IReadOnlyList<ulong?> Handoffs { get; }
    internal int ValueStep { get; }

    internal VerifiedTaskI64Program(VerifiedIrFunction producer, List<ulong?> handoffs, int valueStep)
    {
        Producer = producer;
        Handoffs = Array.AsReadOnly(handoffs.ToArray());
        TimerHandoffs = Handoffs.Count(step => step.HasValue);
        CooperativeHandoffs = Handoffs.Count - TimerHandoffs;
        ValueStep = valueStep;
    }
}

/// <summary>
/// Experimental, explicitly selected source profile. This is not the general
/// Task/Observable binder. The scheduled form retains one scalar result slot.
/// </summary>
public static class TaskI64Source
{
    public static VerifiedTaskI64Program Check(string source)
    {
        var tokens = Tokenize(source);
        int at = 0;
        string Current() => at < tokens.Count ? tokens[at] : "";
        void Expect(string token)
        {
            if (Current() != token)
                throw new FormatException($"Task-i64 profile expected '{token}' at token {at}");
            at++;
        }
        if (Current() == "define") at++;
        if (Current() == "pub") at++;
        bool suspendingEntry = Current() is "susp" or "suspends";
        if (suspendingEntry) at++;
        Expect("fnc"); Expect("main"); Expect("("); Expect(")");
        Expect(":"); Expect("int"); Expect("{");
        string bindingKind = Current();
        if (bindingKind is not ("const" or "let" or "val"))
            throw new FormatException("Task-i64 root requires one explicit Future<int> binding");
        at++;
        bool taskFuture = Current() == "TaskFuture";
        if (taskFuture && bindingKind == "const")
            throw new FormatException("E_CONST: TaskFuture is a runtime-only affine handle");
        if (taskFuture) Expect("TaskFuture"); else Expect("Future");
        Expect("<"); Expect("int"); Expect(">");
        string name = Current();
        if (!IsBinding(name))
            throw new FormatException("Task-i64 Future binding needs an ordinary identifier");
        at++;
        Expect("=");
        bool canonical = Current() == "task";
        if (canonical && (!suspendingEntry || bindingKind == "const"))
            throw new FormatException("Task-i64 scheduled task requires a suspending root and a runtime Future binding");
        if (taskFuture && !canonical)
            throw new FormatException("E_UNSUPPORTED: TaskFuture requires a directly spawned child in the closed Task-i64 profile");
        if (!canonical)
        {
            Expect("Future"); Expect("."); Expect("from_task"); Expect("(");
        }
        Expect("task");
        if (canonical) { Expect("<"); Expect("int"); Expect(">"); }
        Expect("{");
        var handoffs = new List<ulong?>();
        void ReadHandoffs(string? local = null)
        {
            while (Current() is "rt" or "await" or "sleep_blocking" or "std")
            {
                if (!canonical || handoffs.Count >= RootTaskI64.MaxSuspensionSteps)
                    throw new FormatException("Task-i64 suspension requires a bounded scheduled producer");
                if (Current() == "rt")
                {
                    Expect("rt"); Expect("cooperate"); Expect(";");
                    handoffs.Add(null);
                    continue;
                }

                bool explicitAwait = Current() == "await";
                if (explicitAwait) Expect("await");
                string intrinsic = explicitAwait ? "sleep" : "sleep_blocking";
                if (Current() == "std")
                {
                    if (name == "std" || local == "std")
                        throw new FormatException("Task-i64 std.time timer intrinsic is shadowed");
                    Expect("std"); Expect("."); Expect("time"); Expect(".");
                }
                else if (name == intrinsic || local == intrinsic)
                {
                    throw new FormatException("Task-i64 timer intrinsic is shadowed");
                }

                Expect(intrinsic); Expect("(");
                string literal = Current();
                ulong delay = ParseDuration(literal);
                at++;
                if (Current() != ")")
                    throw new FormatException("E_DURATION_LITERAL: expected one contiguous duration literal");
                Expect(")"); Expect(";");
                handoffs.Add(delay);
            }
        }
        void ReturnMarker()
        {
            if (Current() == "^") at++; else Expect("return");
        }
        VerifiedIrFunction ReadScalar()
        {
            var body = new List<string>();
            while (Current() != ";")
            {
                string token = Current();
                if (token.Length == 0)
                    throw new FormatException("Task-i64 producer scalar is unterminated");
                if (!(token.All(c => char.IsAsciiDigit(c) || c == '_') && char.IsAsciiDigit(token[0])) &&
                    token is not ("+" or "-" or "*" or "(" or ")"))
                    throw new FormatException("Task-i64 producer only supports capture-free checked int arithmetic");
                body.Add(token); at++;
            }
            Expect(";");
            // Use the ordinary scalar parser and verified CIL arithmetic.
            return OresIrLowering.Lower(OresParser.Parse(
                "fnc main():int{return " + string.Join(' ', body) + ";}"));
        }

        ReadHandoffs();
        int valueStep = handoffs.Count;
        VerifiedIrFunction producer;
        if (canonical && Current() == "val")
        {
            Expect("val"); Expect("int");
            string local = Current();
            if (!IsBinding(local) || local == name)
                throw new FormatException("Task-i64 scalar slot needs a distinct ordinary identifier");
            Expect(local); Expect("=");
            producer = ReadScalar();
            int before = handoffs.Count;
            ReadHandoffs(local);
            if (before == handoffs.Count)
                throw new FormatException("Task-i64 retained scalar requires a following suspension step");
            ReturnMarker(); Expect(local); Expect(";");
        }
        else
        {
            ReturnMarker();
            producer = ReadScalar();
        }
        if (producer.Instructions.Count > 4096)
            throw new FormatException("Task-i64 producer exceeds 4096 verified operations");
        Expect("}");
        if (!canonical) Expect(")");
        Expect(";");
        // The closed profile admits exactly one observation. Parse a local
        // observation followed by a second observation as a diagnostic-only
        // form; all other local-result shapes remain explicitly unsupported.
        if (taskFuture && (Current() is "val" or "let"))
        {
            at++;
            Expect("int");
            string local = Current();
            if (local.Length == 0 || !IdentifierStart(local[0]) ||
                !local.All(IdentifierPart) || local == name)
                throw new FormatException("Task-i64 result needs a distinct ordinary identifier");
            at++;
            Expect("="); Expect("await"); Expect(name); Expect(";");
            Expect("return");
            if (Current() == local)
            {
                at++;
                Expect("+");
            }
            if (Current() != "await")
                throw new FormatException("E_UNSUPPORTED: local TaskFuture result requires general lowering");
            Expect("await"); Expect(name); Expect(";"); Expect("}");
            if (at != tokens.Count)
                throw new FormatException("Task-i64 root has trailing source");
            throw new FormatException("E_TASK_RESULT_CONSUMED: TaskFuture result cannot be observed twice");
        }
        Expect("return");
        if (taskFuture && Current() != "await")
            throw new FormatException("E_UNSUPPORTED: TaskFuture control/projection requires general lowering");
        if (Current() == "await")
        {
            // Existing direct await path: exactly one checked Future<int>.
            at++;
            Expect(name);
        }
        else
        {
            // The only extra admitted spelling is the *unary* std.await
            // stage on the same owned Future. It does not create a task,
            // coerce payloads, or generalize this restricted source profile.
            Expect(name);
            Expect("|>");
            Expect("std");
            Expect(".");
            Expect("await");
        }
        Expect(";"); Expect("}");
        if (at != tokens.Count) throw new FormatException("Task-i64 root has trailing source");
        return new VerifiedTaskI64Program(producer, handoffs, valueStep);
    }

    internal static ulong ParseDuration(string literal)
    {
        if (literal.Length == 0 || !char.IsAsciiDigit(literal[0]))
            throw new FormatException(literal == "-"
                ? "E_DURATION_LITERAL: duration cannot be negative"
                : "E_DURATION_TYPE: timer requires an unsigned duration literal");

        int suffix = 0;
        while (suffix < literal.Length &&
            (char.IsAsciiDigit(literal[suffix]) || literal[suffix] == '_'))
            suffix++;
        var digits = literal[..suffix];
        for (int i = 1; i < digits.Length; i++)
            if (digits[i] == '_' &&
                (i + 1 == digits.Length || !char.IsAsciiDigit(digits[i + 1])))
                throw new FormatException("E_DURATION_LITERAL: invalid duration digit separator");
        ulong scale = literal[suffix..] switch
        {
            "ns" => 1,
            "us" => 1_000,
            "ms" => 1_000_000,
            "s" => 1_000_000_000,
            "min" => 60_000_000_000,
            "h" => 3_600_000_000_000,
            "" => throw new FormatException("E_DURATION_TYPE: timer duration needs an adjacent unit"),
            _ => throw new FormatException("E_DURATION_LITERAL: unknown duration unit")
        };
        if (!ulong.TryParse(digits.Replace("_", "", StringComparison.Ordinal),
                NumberStyles.None, CultureInfo.InvariantCulture, out ulong magnitude) ||
            magnitude > ulong.MaxValue / scale)
            throw new FormatException("E_DURATION_RANGE: duration exceeds unsigned 64-bit nanoseconds");
        return magnitude * scale;
    }

    internal static List<string> Tokenize(string source, bool iteratorSyntax = false,
        bool udpSyntax = false, bool channelSyntax = false)
    {
        ArgumentNullException.ThrowIfNull(source);
        // Reuse scalar validation (including malformed UTF-16 and byte bounds)
        // on producer expressions below; enforce the whole input budget here.
        if (source.Length > 1_048_576 || Encoding.UTF8.GetByteCount(source) > 1_048_576)
            throw new FormatException("Task-i64 source exceeds 1 MiB");
        if (source.Contains('\0')) throw new FormatException("Task-i64 source contains NUL");
        try { _ = new UTF8Encoding(false, true).GetByteCount(source); }
        catch (EncoderFallbackException error) { throw new FormatException("Task-i64 source contains invalid UTF-16", error); }

        var tokens = new List<string>();
        for (int i = 0; i < source.Length;)
        {
            char c = source[i];
            if (char.IsWhiteSpace(c)) { i++; continue; }
            if (c == '/' && i + 1 < source.Length && source[i + 1] == '/')
            {
                i += 2;
                while (i < source.Length && source[i] is not ('\n' or '\r' or '\u0085' or '\u2028' or '\u2029')) i++;
                continue;
            }
            if (c == '/' && i + 1 < source.Length && source[i + 1] == '*')
            {
                i += 2; int depth = 1;
                while (depth > 0)
                {
                    if (i >= source.Length) throw new FormatException("Unterminated Task-i64 comment");
                    if (i + 1 < source.Length && source[i] == '/' && source[i + 1] == '*')
                    { if (++depth > 128) throw new FormatException("Task-i64 comment depth exceeds 128"); i += 2; }
                    else if (i + 1 < source.Length && source[i] == '*' && source[i + 1] == '/')
                    { depth--; i += 2; }
                    else i++;
                }
                continue;
            }
            int start = i++;
            if (i < source.Length && ((c == '|' && source[i] == '>') ||
                (c is '<' or '>' && source[i] == c) || (iteratorSyntax && c == '&' && source[i] == '&') ||
                (channelSyntax && c == '-' && source[i] == '>')))
            {
                i++;
                tokens.Add(source[start..i]);
                if (tokens.Count > 100_000) throw new FormatException("Task-i64 token budget exceeded");
                continue;
            }
            if (udpSyntax && c == '"' &&
                source.AsSpan(start).StartsWith("\"127.0.0.1\"", StringComparison.Ordinal))
            {
                i = start + "\"127.0.0.1\"".Length;
                tokens.Add(source[start..i]);
                if (tokens.Count > 100_000) throw new FormatException("Task-i64 token budget exceeded");
                continue;
            }
            if (IdentifierPart(c))
            {
                while (i < source.Length && IdentifierPart(source[i])) i++;
            }
            else if (!"(){}:;=<>.,+-*^".Contains(c) && !(iteratorSyntax && c == '!'))
                throw new FormatException($"Unsupported Task-i64 source character at offset {start}");
            if (i - start > 128) throw new FormatException("Task-i64 token exceeds 128 characters");
            tokens.Add(PrimitiveSpelling.Resolve(source[start..i], tokens.Count > 0 && tokens[^1] == "."));
            if (tokens.Count > 100_000) throw new FormatException("Task-i64 token budget exceeded");
        }
        return tokens;
    }

    internal static bool IsBinding(string name) => !(name.Length is < 1 or > 128 || !IdentifierStart(name[0]) ||
            !name.All(IdentifierPart) || PrimitiveSpelling.IsSized(name) || name is "task" or "await" or "return" or "susp" or "suspends" or "val" or "sync" or
                "Future" or "TaskFuture" or "Task" or "self" or "main" or "int" or "let" or "const" or
                "throw" or "raise" or "panic" or "async" or "suspend" or "spawn" or
                "actor" or "class" or "if" or "else" or "while" or "for" or "end" or
                "true" or "false" or "fnc" or "pub" or "define" or "rt" or "cooperate" or "yield");

    private static bool IdentifierStart(char c) => char.IsAsciiLetter(c) || c == '_';
    private static bool IdentifierPart(char c) => char.IsAsciiLetterOrDigit(c) || c == '_';
}

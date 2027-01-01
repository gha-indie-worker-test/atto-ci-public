namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private static NominalType TryWriteType(NominalType payload) => new("TryWriteResult", payload);

        private Value ReadImmediateChannelWrite()
        {
            if (inStateGuard || HasActiveLocalLoans || callLoans.Count != 0)
                throw Error("EFFECT", "immediate channel admission requires an execution context without active loans");
            Value channel = Prefix();
            if (!channel.Type.Channel) throw Error("TYPE", "try writech requires a typed channel");
            EnsureReadable(channel);
            Expect(",");
            NominalType payload = channel.Type.Argument!;
            Value value = CheckArgument(Expression(expected: payload), payload,
                payload.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
            ValidateActorTransfer(payload);
            return new Value(TryWriteType(payload), Access.Owned,
                $"{channel.Code}.TryWriteImmediate({value.Code})", Writable: true);
        }

        private Value ReadImmediateChannelRead()
        {
            if (inStateGuard || HasActiveLocalLoans || callLoans.Count != 0)
                throw Error("EFFECT", "immediate channel read requires an execution context without active loans");
            Value channel = Prefix();
            if (!channel.Type.Channel) throw Error("TYPE", "try readch requires a typed channel");
            EnsureReadable(channel);
            NominalType payload = channel.Type.Argument!;
            return new Value(new NominalType("Option", payload), Access.Owned,
                $"GuestChannelOps.ReadImmediate({channel.Code})", Writable: true);
        }

        // `nb readch ch` and `nb writech ch, value`.
        private Value ReadPendingChannelOperation()
        {
            bool write = Take("writech");
            if (!write) Expect("readch");
            borrowObserver?.Unavailable("pending channel operation requires its typed receipt");
            if (method!.ActorKey is not null || inStateGuard || HasActiveLocalLoans || callLoans.Count != 0)
                throw Error("EFFECT", "a pending channel operation requires a function or task without active loans");
            Value channel = Prefix();
            if (!channel.Type.Channel) throw Error("TYPE", "nb readch and nb writech require a typed channel");
            EnsureReadable(channel);
            NominalType payload = channel.Type.Argument!;
            startsTasks = true;
            if (!write)
                return new Value(new NominalType("Future", payload), Access.Owned, channel.Code + ".StartRead()", Writable: true);
            Expect(",");
            RequireOneTask(payload);
            Value value = CheckArgument(Expression(expected: payload), payload,
                payload.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
            return new Value(new NominalType("Future", Void), Access.Owned, $"{channel.Code}.StartWrite({value.Code})", Writable: true);
        }

        private Value ChannelMember(Value receiver, string member)
        {
            EnsureReadable(receiver);
            if (member == "is_closed")
            {
                Expect("("); Expect(")");
                return new Value(Bool, Access.Value, receiver.Code + ".IsClosed");
            }
            if (member == "depth") return new Value(Int, Access.Value, receiver.Code + ".Depth");
            if (member == "close")
            {
                if (inStateGuard) throw Error("EFFECT", "channel close cannot run under a state guard");
                Expect("("); Expect(")");
                return new Value(Void, Access.Value, receiver.Code + ".Close()");
            }
            throw Error("CHANNEL", "unknown typed channel member " + member);
        }

        private bool ReadChannelWriteMatch(int indentation)
        {
            if (Take("<")) { Expect("void"); Expect(">"); }
            Value outcome = Expression();
            if (Matchable(outcome.Type)) return ReadEnumMatch(outcome, indentation);
            if (outcome.Type.Option || outcome.Type.Result) return ReadResultMatch(outcome, indentation);
            if (outcome.Type.Name != "TryWriteResult")
                throw Error("MATCH", "channel probe match requires TryWriteResult");
            outcome = ConsumeIntrinsicReceiver(outcome);
            Expect("over");
            string result = "__channel_match_" + nextBinding++;
            Line(indentation, $"var {result} = {outcome.Code};");

            var before = LiveBindings();
            Dictionary<Binding, BindingLiveness>? merged = null;
            var variants = new HashSet<string>(StringComparer.Ordinal);
            bool allReturn = true;
            while (Take("on"))
            {
                Restore(before);
                string variant = Name();
                if (variant is not ("Accepted" or "Full" or "Closed") || !variants.Add(variant))
                    throw Error("MATCH", "invalid or duplicate channel probe arm");
                string? binder = null;
                if (variant != "Accepted")
                {
                    Expect("("); binder = Name(); Expect(")");
                }
                Expect("->"); Expect("{");
                string condition = $"{result}.Kind == SourceChannelWriteKind.{variant}";
                Line(indentation, variants.Count == 1 ? $"if ({condition})" : $"else if ({condition})");
                Line(indentation, "{");
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                if (binder is not null)
                {
                    NominalType payload = outcome.Type.Argument!;
                    Binding recovered = Bind(binder, payload, owner: payload.Owned, mutable: false,
                        writable: payload.Owned);
                    Line(indentation + 1, $"{TypeCode(payload)} {recovered.Code} = {result}.TakePayload(SourceChannelWriteKind.{variant});");
                }
                bool returns = Statements(indentation + 1, "}");
                Expect("}"); LeaveScope(); Line(indentation, "}");
                if (!returns)
                {
                    allReturn = false;
                    var after = LiveBindings();
                    if (merged is null) merged = after;
                    else { Join(merged, after); merged = LiveBindings(); }
                }
                Take(",");
            }
            Expect("end"); Take(";");
            if (variants.Count != 3) throw Error("MATCH", "channel probe match requires Accepted, Full and Closed");
            Line(indentation, "else throw new InvalidOperationException(\"Unknown channel probe outcome\");");
            Restore(merged ?? before);
            return allReturn;
        }

        private void EmitChannelCoreTypes()
        {
            output.AppendLine("""
                internal static class GuestChannelOps
                {
                    internal static GuestOption<T> ReadImmediate<T>(SourceChannel<T> channel)
                    {
                        SourceChannelReadProbe<T> read = channel.TryReadImmediate();
                        return read.HasValue ? GuestOption<T>.Some(read.Value) : GuestOption<T>.None();
                    }
                }
                """);
        }
    }
}

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // Fixed target lists and reserved actors: ActorTargets<T>, its builder,
        // DeliveryReport and ActorSlot<A>. Lists and reports are immutable copies.
        private static readonly NominalType DeliveryReportType = new("DeliveryReport");
        private static readonly NominalType TargetsErrorType = new(EnumPrefix + "TargetsError");
        private static readonly NominalType DeliveryStatusType = new(EnumPrefix + "DeliveryStatus");
        private bool usesTargets;
        private bool spawnArguments;

        private static bool IsTargetNativeType(NominalType type) =>
            type.Name is "ActorTargets" or "ActorTargetsBuilder" or "ActorSlot" or "DeliveryReport";

        private void DiscoverTargets()
        {
            usesTargets = sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text is "ActorTargets" or "ActorSlot"));
            if (!usesTargets) return;
            EnumDeclaration Plain(string name, params string[] variants)
            {
                var declared = new EnumDeclaration(name, "", true) { Read = true };
                declared.Variants.AddRange(variants.Select(variant => new EnumVariant(variant, [])));
                return declared;
            }
            // Both orders are the numbers SourceActorTargets reports.
            enums.Add("TargetsError", Plain("TargetsError", "DuplicateTarget", "InvalidTarget", "ResourceLimit"));
            enums.Add("DeliveryStatus", Plain("DeliveryStatus", "Admitted", "Full", "Closed", "Terminated", "Denied"));
        }

        private bool TryReadTargetType(out NominalType type)
        {
            type = Void;
            if (!usesTargets) return false;
            if (Current.Text == "DeliveryReport" && !classes.ContainsKey(currentScope.Canonical("DeliveryReport")))
            {
                index++;
                type = DeliveryReportType;
                return true;
            }
            if (Current.Text is not ("ActorTargets" or "ActorTargetsBuilder" or "ActorSlot") || tokens[index + 1].Text != "<") return false;
            string name = Current.Text;
            index++;
            Expect("<");
            if (name == "ActorSlot")
            {
                string actor = NominalName();
                if (!mailActorKeys.Contains(actor)) throw Error("TYPE", "ActorSlot requires a general actor");
                type = new NominalType(name, LocalActorReference(actor));
            }
            else
            {
                NominalType message = ReadType();
                bool Copyable(NominalType part) => part == Int || part == Double || part == Bool || part.Enum &&
                    EnumOf(part).Variants.All(variant => variant.Fields.All(field => Copyable(field.Type)));
                if (!Copyable(message)) throw Error("TYPE", "ActorTargets messages are int, double, bool or an enum of those");
                type = new NominalType(name, message);
            }
            Expect(">");
            return true;
        }

        private string TargetEntry(NominalType message)
        {
            Value target = Expression();
            if (!IsMailActorReference(target.Type)) throw Error("TYPE", "a target is a general ActorRef");
            if (!localActors[target.Type.Name["ActorRef:".Length..]].Contracts.ContainsKey(message))
                throw Error("TYPE", "this actor does not receive the list's message");
            return target.Code;
        }

        // `ActorTargets<T>.of(...)`, `.builder(limit)` and `ActorSlot<A>.reserve()`.
        private Value TargetFactory(NominalType type)
        {
            if (inStateGuard) throw Error("STATE", "actor operation inside a critical state guard");
            Expect(".");
            string name = Name();
            if (type.Name == "ActorSlot")
            {
                if (name != "reserve") throw Error("ACTOR", "ActorSlot<A> has reserve()");
                Expect("("); Expect(")");
                evaluatedEffects++;
                return new Value(type, Access.Owned,
                    $"NominalProgram.{ReserveIdentifier(type.Argument!.Name["ActorRef:".Length..])}()", Writable: true);
            }
            if (type.Name != "ActorTargets") throw Error("ACTOR", "a builder comes from ActorTargets<T>.builder(limit)");
            if (name == "builder")
                return new Value(new NominalType("ActorTargetsBuilder", type.Argument), Access.Owned,
                    $"new SourceActorTargetsBuilder({Arguments([new Parameter("limit", Int, ParameterMode.Value)])})", Writable: true);
            if (name != "of") throw Error("ACTOR", "ActorTargets<T> has of(...) and builder(limit)");
            Expect("(");
            var targets = new List<string>();
            while (!Take(")"))
            {
                if (targets.Count != 0) Expect(",");
                targets.Add(TargetEntry(type.Argument!));
            }
            evaluatedEffects++;
            return TargetList(type, $"SourceActorTargets.Of({string.Join(", ", targets)})");
        }

        private static Value TargetList(NominalType type, string checkedList) => new(new NominalType("Result", type, TargetsErrorType),
            Access.Owned, $"GuestTargets.List({checkedList})", Writable: true);

        private Value TargetMember(Value receiver, string member)
        {
            NominalType type = receiver.Type;
            if (inStateGuard && type != DeliveryReportType) throw Error("STATE", "actor operation inside a critical state guard");
            switch (type.Name, member)
            {
                case ("DeliveryReport", "count" or "admitted_count"):
                    return new Value(Int, Access.Value, receiver.Code + (member == "count" ? ".Count" : ".AdmittedCount"));
                case ("DeliveryReport", "status_at"):
                    return new Value(DeliveryStatusType, Access.Value,
                        $"new {EnumIdentifier("DeliveryStatus")}({receiver.Code}.StatusAt({Arguments([new Parameter("index", Int, ParameterMode.Value)])}))");
                case ("ActorTargetsBuilder", "add"):
                {
                    EnsureReadable(receiver);
                    Expect("(");
                    string target = TargetEntry(type.Argument!);
                    Expect(")");
                    evaluatedEffects++;
                    return new Value(Void, Access.Value, $"{receiver.Code}.Add({target})");
                }
                case ("ActorTargetsBuilder", "build"):
                    EnsureReadable(receiver);
                    Expect("("); Expect(")");
                    evaluatedEffects++;
                    return TargetList(new NominalType("ActorTargets", type.Argument), receiver.Code + ".Build()");
                case ("ActorSlot", "actor_ref"):
                    EnsureReadable(receiver);
                    Expect("("); Expect(")");
                    return new Value(type.Argument!, Access.Value, receiver.Code + ".Actor");
                case ("ActorSlot", "spawn"):
                {
                    LocalActor actor = localActors[type.Argument!.Name["ActorRef:".Length..]];
                    RequireNotDurable(actor);
                    RequireNoOutput(actor);
                    spawnArguments = true;
                    string args = Arguments(actor.Init?.Parameters ?? []);
                    receiver = ConsumeIntrinsicReceiver(receiver);
                    return new Value(Void, Access.Value, $"NominalProgram.{StartIdentifier(actor.Key)}({receiver.Code}{(args.Length == 0 ? "" : ", " + args)})");
                }
            }
            throw Error("ACTOR", type.Name switch
            {
                "ActorTargets" => "broadcast is called on an actor's own `val` field",
                "ActorSlot" => "ActorSlot has actor_ref() and spawn(...)",
                "ActorTargetsBuilder" => "an ActorTargets builder has add(ref) and build()",
                _ => "a DeliveryReport has count, admitted_count and status_at(index)"
            });
        }

        // `self.targets.broadcast(message)`, after `self.targets`.
        private Value Broadcast(LocalActor actor, Field field)
        {
            if (inStateGuard) throw Error("STATE", "broadcast inside a critical state guard");
            if (!Take(".") || !Take("broadcast"))
                throw Error("SEALED", "an ActorTargets field has only broadcast(message): " + field.Name);
            if (InMailActorInit) throw Error("STATE", "init cannot send");
            if (!method!.StateRead) throw Error("STATE", "broadcast requires `using state.read`");
            NominalType message = field.Type.Argument!;
            string payload = Arguments([new Parameter("message", message, ParameterMode.Value)]);
            string state = TypeIdentifier(actor.State!.Name);
            return new Value(DeliveryReportType, Access.Value,
                $"{CurrentActorMail().Code}.HandleState(actorState, false, ({state} s) => s.{FieldIdentifier(field.Name)}).Broadcast({SendMark(message)}{payload})");
        }

        private void EmitTargetCoreTypes()
        {
            if (!usesTargets) return;
            output.AppendLine($$"""
                internal static class GuestTargets
                {
                    internal static GuestResult<SourceActorTargets, {{EnumIdentifier("TargetsError")}}> List((SourceActorTargets? List, long Error) made) =>
                        made.List is { } list ? GuestResult<SourceActorTargets, {{EnumIdentifier("TargetsError")}}>.Ok(list)
                            : GuestResult<SourceActorTargets, {{EnumIdentifier("TargetsError")}}>.Err(new {{EnumIdentifier("TargetsError")}}(made.Error));
                }
                """);
        }
    }
}

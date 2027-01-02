namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string FileModule = "@atto.std/fs.atto";
        private const string SqliteModule = "@atto.std/db/sqlite.atto";
        private static readonly NominalType TextTailType = new("SourceTextTail");
        private static readonly NominalType SqliteConnectionType = new("SourceSqliteConnection");
        private static readonly NominalType SqliteStatementType = new("SourceSqliteStatement");
        private static readonly NominalType DbErrorType = new("DbError");
        private static readonly NominalType SelectPlanType = new("SelectPlan");
        private static readonly NominalType SelectResultType = new("SelectResult");
        private static readonly NominalType LineResultType = new("Result",
            new NominalType("Option", new NominalType("String")), new NominalType("IoError"));
        private long nextSelectSite;

        private static bool IsProcessModule(string identity) => identity is FileModule or SqliteModule;

        private static bool IsProcessNativeType(NominalType type) => type == TextTailType ||
            type == SqliteConnectionType || type == SqliteStatementType || type == DbErrorType ||
            type == SelectPlanType || type == SelectResultType;

        private bool TryReadProcessType(out NominalType type)
        {
            if (Take("SelectPlan")) { type = SelectPlanType; return true; }
            if (Take("SelectResult")) { type = SelectResultType; return true; }
            if (currentScope.Imports.TryGetValue(Current.Text, out var imported) && AtProcessMember(imported, index + 1))
            {
                index++;
                Expect(".");
                string name = Name();
                type = (imported.TargetIdentity, name) switch
                {
                    (FileModule, "TextTail") => TextTailType,
                    (SqliteModule, "Connection") => SqliteConnectionType,
                    (SqliteModule, "Statement") => SqliteStatementType,
                    (SqliteModule, "DbError") => DbErrorType,
                    _ => throw Error("TYPE", "unknown hosted module type " + name)
                };
                return true;
            }
            type = null!;
            return false;
        }

        // std.fs is the shared library file. Only its tails are built into this compiler.
        private bool AtProcessMember(ResolvedSourceImport imported, int dot) => imported.TargetIdentity == SqliteModule ||
            imported.TargetIdentity == FileModule && imported.Import.Qualifies && tokens[dot].Text == "." &&
            tokens[dot + 1].Text is "open_text_tail" or "TextTail";

        private sealed record HostOperation(string Library, string Code, NominalType Result, bool Suspends, params Parameter[] Parameters);

        // What the runtime does for one library file each, which alone may call it.
        private static HostOperation? FindHostOperation(string name) => name switch
        {
            "host_fs.read_text" => new("std/fs", "SourceHttpEnvironment.ReadTextAsync", Text, true, new Parameter("path", Text, ParameterMode.Value)),
            "host_fs.write_text" => new("std/fs", "SourceHttpEnvironment.WriteTextAsync", Void, true,
                new Parameter("path", Text, ParameterMode.Value), new Parameter("text", Text, ParameterMode.Value)),
            _ => null,
        };

        private bool AtHostOperation(string identifier) => identifier is "host_fs" && Current.Text == "." &&
            !currentScope.Imports.ContainsKey(identifier) && !scopes.Any(names => names.ContainsKey(identifier));

        private Value HostOperationCall(string module)
        {
            Expect(".");
            string name = module + "." + Name();
            HostOperation operation = FindHostOperation(name) ?? throw Error("CALL", "unknown host operation " + name);
            if (currentScope.Unit.Identity != "@atto." + operation.Library + ".atto")
                throw Error("EFFECT", $"E_HOST_OPERATION: only atto.{operation.Library} can call {name}, so import that file");
            if (inStateGuard || operation.Suspends && !method!.Suspend) throw Error("EFFECT", name + " requires a suspending callable");
            string code = $"{operation.Code}({Arguments(operation.Parameters)})";
            if (!operation.Suspends) return new Value(operation.Result, Access.Value, code);
            var type = new NominalType("Future", operation.Result);
            return new Value(type, Access.Owned, operation.Result.Void ? code : FutureExpression(operation.Result, code), Writable: true,
                StartedCall: true, ReportOwner: borrowObserver?.InitializeTemporary(type, Current.Offset) ?? 0);
        }

        private Value ProcessOperation(NominalType success, NominalType error, string call) =>
            new(new NominalType("Result", success, error), Access.Owned, $"GuestProcessIo.Wrap({call})", Writable: true);

        private Value ProcessModuleCall(string module, string operation)
        {
            if (inStateGuard || method!.ActorKey is not null && !(InLocalActor && method.ActorHook && module == SqliteModule))
                throw Error("EFFECT", "source file and database capabilities require root admission");
            if (module == FileModule && operation == "open_text_tail")
            {
                if (!method.Suspend || HasActiveLocalLoans || HasCallLoans)
                    throw Error("EFFECT", "tail snapshot requires a suspended caller with no active loans");
                string args = Arguments([new Parameter("path", Text, ParameterMode.Value),
                    new Parameter("window", Int, ParameterMode.Value)]);
                return ProcessOperation(TextTailType, IoErrorValue, $"await SourceHttpEnvironment.OpenTextTailAsync({args})");
            }
            if (module == SqliteModule && operation == "open_readonly")
            {
                string args = Arguments([new Parameter("path", Text, ParameterMode.Value)]);
                return ProcessOperation(SqliteConnectionType, DbErrorType, $"SourceHttpEnvironment.OpenSqliteReadonly({args})");
            }
            throw Error("CALL", "unknown checked hosted module operation " + operation);
        }

        private Value ProcessNativeMember(Value receiver, string member)
        {
            if (receiver.Type == DbErrorType)
            {
                EnsureReadable(receiver);
                return member switch
                {
                    "message" => new Value(Text, Access.Value, receiver.Code + ".Message"),
                    "code" => new Value(Int, Access.Value, receiver.Code + ".Code"),
                    _ => throw Error("TYPE", "unknown DbError property " + member)
                };
            }
            if (receiver.Type == SelectResultType)
            {
                if (member == "index") return new Value(Int, Access.Value, receiver.Code + ".Index");
                if (member != "value" || receiver.Binding is { SelectedValueLive: false })
                    throw Error("MOVED", "selection result value is unavailable");
                return new Value(LineResultType, Access.Borrow, receiver.Code + ".Value", receiver.Binding,
                    Path: ".value", MoveCode: receiver.Code + ".TakeValue()");
            }
            if (receiver.Type == SelectPlanType)
            {
                if (member != "close") throw Error("CALL", "unknown SelectPlan operation " + member);
                Expect("("); Expect(")");
                receiver = ConsumeIntrinsicReceiver(receiver);
                return new Value(Void, Access.Value, receiver.Code + ".Close()");
            }
            if (receiver.Type == TextTailType)
            {
                switch (member)
                {
                    case "initial_count":
                        EnsureReadable(receiver); Expect("("); Expect(")");
                        return new Value(Int, Access.Value, receiver.Code + ".InitialCount()");
                    case "initial_at":
                        EnsureReadable(receiver);
                        string at = Arguments([new Parameter("index", Int, ParameterMode.Value)], receiver);
                        return new Value(Text, Access.Value, $"{receiver.Code}.InitialAt({at})");
                    case "release_initial":
                        EnsureWritable(receiver); Expect("("); Expect(")");
                        return new Value(Void, Access.Value, receiver.Code + ".ReleaseInitial()");
                    case "close":
                        EnsureWritable(receiver); Expect("("); Expect(")");
                        return ProcessOperation(Bool, IoErrorValue, receiver.Code + ".Close()");
                }
            }
            if (receiver.Type == SqliteConnectionType)
            {
                EnsureWritable(receiver);
                if (member == "prepare")
                {
                    string sql = Arguments([new Parameter("sql", Text, ParameterMode.Value)], receiver, mutableReceiver: true);
                    return ProcessOperation(SqliteStatementType, DbErrorType, $"{receiver.Code}.Prepare({sql})");
                }
                if (member == "close")
                {
                    Expect("("); Expect(")");
                    return ProcessOperation(Bool, DbErrorType, receiver.Code + ".Close()");
                }
            }
            if (receiver.Type == SqliteStatementType)
            {
                switch (member)
                {
                    case "bind_text":
                        EnsureWritable(receiver);
                        string args = Arguments([new Parameter("index", Int, ParameterMode.Value),
                            new Parameter("text", Text, ParameterMode.Value)], receiver, mutableReceiver: true);
                        return ProcessOperation(Bool, DbErrorType, $"{receiver.Code}.BindText({args})");
                    case "step":
                        EnsureWritable(receiver); Expect("("); Expect(")");
                        return ProcessOperation(Bool, DbErrorType, receiver.Code + ".Step()");
                    case "column_text":
                        EnsureReadable(receiver);
                        string column = Arguments([new Parameter("index", Int, ParameterMode.Value)], receiver);
                        return ProcessOperation(Text, DbErrorType, $"{receiver.Code}.ColumnText({column})");
                    case "close":
                        EnsureWritable(receiver); Expect("("); Expect(")");
                        return ProcessOperation(Bool, DbErrorType, receiver.Code + ".Close()");
                }
            }
            throw Error("CALL", "unknown checked process capability operation " + member);
        }

        private (string Code, NominalType Payload) ReadSelectEndpoint()
        {
            if (Take("stdio")) { Expect("."); Expect("in"); return ("SourceHttpEnvironment.StdinReadCase()", LineResultType); }
            if (Take("process")) { Expect("."); Expect("stdin"); return ("SourceHttpEnvironment.StdinReadCase()", LineResultType); }
            Value receiver = Prefix();
            if (receiver.Type.Channel)
                return ($"SourceSelectCase.ReadChannel({receiver.Code})", receiver.Type.Argument!);
            RequireType(receiver, TextTailType);
            EnsureReadable(receiver);
            if (receiver.Binding is not { Owns: true } || receiver.Path.Length != 0)
                throw Error("BORROW", "selection descriptor requires an owned tail endpoint");
            return ($"SourceSelectCase.ReadTail({receiver.Code})", LineResultType);
        }

        private Value ReadSelectPlan()
        {
            if (method!.ActorKey is not null || inStateGuard)
                throw Error("EFFECT", "selection plan requires the root process context");
            Expect("."); Expect("from_list"); Expect("("); Expect("[");
            var cases = new List<string>();
            do
            {
                if (cases.Count == 32) throw Error("LIMIT", "selection plan cases");
                Expect("SelectCase"); Expect("."); Expect("read"); Expect("(");
                var endpoint = ReadSelectEndpoint();
                if (endpoint.Payload != LineResultType) throw Error("SELECT", "line selection plan requires complete-line endpoints");
                cases.Add(endpoint.Code);
                Expect(")");
            } while (Take(",") && Current.Text != "]");
            Expect("]"); Expect(")");
            return new Value(SelectPlanType, Access.Owned,
                $"SourceHttpEnvironment.CreateSelectPlan({string.Join(", ", cases)})", Writable: true);
        }

        private Value ReadSelectExpression()
        {
            RequireWaitingCleanup();
            if (!method!.Suspend || method.ActorKey is not null || inStateGuard || HasActiveLocalLoans || HasCallLoans)
                throw Error("EFFECT", "selection requires an admitted suspended root without active loans");
            if (!Take("<"))
            {
                Expect("fair"); Expect("from");
                Value plan = Prefix();
                RequireType(plan, SelectPlanType);
                EnsureReadable(plan);
                return new Value(SelectResultType, Access.Owned,
                    $"({AwaitStep($"GuestProcessIo.SelectAsync({plan.Code})")})", Writable: true);
            }
            NominalType result = ReadType();
            ValidateType(result);
            Expect(">");
            // `select<T> { when ... }` or `select<T> over when ... end`, also with `fair`.
            string close = Take("{") ? "}" : "end";
            if (close == "end") { Take("fair"); Expect("over"); }
            var cases = new List<string>();
            var arms = new List<string>();
            var bodies = new List<(int Start, int Next, NominalType Payload)>();
            // Every endpoint is evaluated before any arm runs. Check them in
            // order against one state, then start each arm after all of them.
            while (Take("when"))
            {
                if (cases.Count == 32) throw Error("LIMIT", "selection cases");
                (string Code, NominalType Payload) endpoint;
                if (Take("readch")) endpoint = ReadSelectEndpoint();
                else
                {
                    Expect("await");
                    keptCallAt = index;
                    Value ready = Prefix();
                    if (ready.Type.Name != "Future" || ready.Type.Argument!.Void)
                        throw Error("SELECT", "select await requires a typed non-void Future receipt");
                    endpoint = ($"SourceSelectCase.AwaitTask({ready.Code})", ready.Type.Argument!);
                }
                cases.Add(endpoint.Code);
                Expect(":");
                int body = index;
                SkipSelectArm(close);
                bool more = Take(",");
                bodies.Add((body, index, endpoint.Payload));
                if (!more && Current.Text != "when") break;
            }
            Expect(close);
            int afterSelection = index;
            var before = LiveBindings();
            Dictionary<Binding, BindingLiveness>? merged = null;
            for (int arm = 0; arm < bodies.Count; arm++)
            {
                (int start, int next, NominalType payload) = bodies[arm];
                index = start;
                Restore(before);
                if (!Take("val") && ReadType() != payload) throw Error("SELECT", "selection binder type differs from endpoint payload");
                string binder = Name(); Expect("->");
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                Binding line = Bind(binder, payload, owner: payload.Owned, mutable: false, writable: payload.Owned);
                Value value = Expression(expected: result);
                value = CheckArgument(value, result, result.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                string selected = "__selection" + line.Code;
                string convert = payload == LineResultType
                    ? $"GuestProcessIo.WrapLine((SourceLineOutcome){selected})"
                    : $"({TypeCode(payload)}){selected}";
                arms.Add($"{selected} => {{ {TypeCode(payload)} {line.Code} = {convert}; return {value.Code}; }}");
                LeaveScope();
                var after = LiveBindings();
                if (merged is null) merged = after;
                else { Join(merged, after); merged = LiveBindings(); }
                Take(",");
                // The scan above only finds arm boundaries. The checked parse
                // must consume exactly the same tokens.
                if (index != next)
                    throw Error("SYNTAX", "selection arm must be one expression");
            }
            index = afterSelection;
            if (merged is null) throw Error("SELECT", "selection requires at least one arm");
            Restore(merged);
            long site = ++nextSelectSite;
            string call = $"({AwaitStep($"SourceHttpEnvironment.SelectValueAsync({site}L, {string.Join(", ", cases)})")})";
            return new Value(result, result.Owned ? Access.Owned : Access.Value,
                $"GuestProcessIo.MapValueSelection<{TypeCode(result)}>({call}, {string.Join(", ", arms)})", Writable: result.Owned);
        }

        private void SkipSelectArm(string close)
        {
            int nested = 0;
            for (; Current.Text.Length != 0; index++)
            {
                string token = Current.Text;
                // The comma between two arms can be left out.
                if (nested == 0 && (token == close || token == "when" ||
                        token == "," && index + 1 < tokens.Count && (tokens[index + 1].Text == "when" || tokens[index + 1].Text == close)))
                    return;
                if (token is "(" or "[" or "{" or "match" or "over") nested++;
                else if (token is ")" or "]" or "}" or "end") nested--;
            }
            throw Error("SYNTAX", "unterminated selection");
        }

        private void EmitProcessCoreTypes()
        {
            output.AppendLine("""
                internal sealed class GuestSelectResult
                {
                    internal long Index { get; }
                    private GuestResult<GuestOption<string>, SourceIoError>? value;
                    internal GuestSelectResult(SourceSelectedLine selected)
                    { Index = selected.Index; value = GuestProcessIo.WrapLine(selected.Outcome); }
                    internal GuestResult<GuestOption<string>, SourceIoError> Value =>
                        value ?? throw new InvalidOperationException("Selection value already moved");
                    internal GuestResult<GuestOption<string>, SourceIoError> TakeValue()
                    {
                        var result = Value;
                        value = null;
                        return result;
                    }
                }

                internal static class GuestProcessIo
                {
                    internal static GuestResult<T, E> Wrap<T, E>(SourceOperation<T, E> operation) where E : class =>
                        operation.Error is { } error ? GuestResult<T, E>.Err(error) : GuestResult<T, E>.Ok(operation.Value);
                    internal static GuestResult<GuestOption<string>, SourceIoError> WrapLine(SourceLineOutcome outcome)
                    {
                        if (outcome.Error is { } error)
                            return GuestResult<GuestOption<string>, SourceIoError>.Err(error);
                        return GuestResult<GuestOption<string>, SourceIoError>.Ok(outcome.Line is { } line
                            ? GuestOption<string>.Some(line) : GuestOption<string>.None());
                    }
                    internal static async Task<GuestResult<GuestOption<string>, SourceIoError>> ReadLineAsync() =>
                        WrapLine(await SourceHttpEnvironment.ReadLineAsync());
                    internal static GuestOption<GuestResult<GuestOption<string>, SourceIoError>> TryReadLine() =>
                        SourceHttpEnvironment.TryReadLine() is { } outcome
                            ? GuestOption<GuestResult<GuestOption<string>, SourceIoError>>.Some(WrapLine(outcome))
                            : GuestOption<GuestResult<GuestOption<string>, SourceIoError>>.None();
                    internal static async Task<GuestSelectResult> SelectAsync(SourceSelectPlan plan) =>
                        new(await SourceHttpEnvironment.SelectLineAsync(plan));
                    internal static async Task<GuestSelectResult> SelectStaticAsync(long site, params SourceSelectCase[] cases) =>
                        new(await SourceHttpEnvironment.SelectLineAsync(site, cases));
                    internal static T MapSelection<T>(GuestSelectResult selected,
                        params Func<GuestResult<GuestOption<string>, SourceIoError>, T>[] arms) =>
                        arms[checked((int)selected.Index)](selected.TakeValue());
                    internal static T MapValueSelection<T>(SourceSelectedValue selected, params Func<object, T>[] arms) =>
                        arms[checked((int)selected.Index)](selected.Value);
                }
                """);
        }
    }
}

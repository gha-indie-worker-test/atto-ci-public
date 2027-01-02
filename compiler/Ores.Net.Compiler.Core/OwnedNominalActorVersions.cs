using System.Globalization;
using System.Text.RegularExpressions;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // `upgrade from (...)` and `downgrade to (...)` blocks of a general actor
        // (atto-spec proposals/actor-upgrade-from-syntax-v1.md), and what a program
        // tells the runtime about its actors so that a live one can change its code.
        private const string Impure = "a migration block may only use constants, operators, enum values, " +
            "Integer arithmetic and the fields it is given, not calls or the new state";

        /// <summary>One block as written. The body is the tokens from BodyStart to its closing brace.</summary>
        private sealed record MailMigration(string Unit, bool Reverse, IReadOnlyList<Field> Header, string From, string To,
            int Start, int BodyStart, string Identifier)
        {
            internal string Title => Reverse ? "downgrade to" : "upgrade from";
        }
        private readonly Dictionary<string, List<MailMigration>> mailMigrations = new(StringComparer.Ordinal);

        private bool AtMigration => (Current.Text, tokens[Math.Min(index + 1, tokens.Count - 1)].Text) is ("upgrade", "from") or ("downgrade", "to");

        private FormatException MigrationError(string code, string message) =>
            new($"{code}: {message} ({currentScope.Unit.Identity}, offset {Current.Offset})");

        private bool MailStateType(NominalType type) => type.Scalar || type.Enum || type.Targets || IsMailActorReference(type) || StateOption(type);

        // An Option of a value without an owner. The state keeps it as text, so
        // every read makes an Option of its own.
        private bool StateOption(NominalType type) => type.Option && type.Argument is { } inner &&
            (inner.Scalar || inner.Enum || IsMailActorReference(inner) || StateOption(inner));
        private bool storesOptions;

        // An array of values that a program of another version can read.
        private bool StateArrayType(NominalType type) => type.Inverted || type.Array && type.Argument is { } element &&
            (element == Int || element == Double || element == Bool || element == Text || element.Enum && EnumOf(element).Plain);

        private void ReadMailMigration(string key)
        {
            int start = index;
            bool reverse = Take("downgrade");
            index += reverse ? 1 : 2;
            string title = reverse ? "downgrade to" : "upgrade from";
            var header = new List<Field>();
            Expect("(");
            do
            {
                NominalType type = ReadType();
                if (!MailStateType(type)) throw Error("STATE", title + ": this type cannot be actor state");
                storesOptions |= type.Option;
                string field = Name();
                if (header.Any(known => known.Name == field)) throw Error("DUPLICATE", $"{title}: duplicate field '{field}'");
                header.Add(new Field(field, type, true, false, false, null));
                if (header.Count > 256) throw Error("LIMIT", title + ": too many fields");
            } while (Take(","));
            Expect(")"); Expect("as"); Expect("|");
            string from = Current.Text == "self" ? throw Error("NAME", title + ": the two binders need names of their own") : Name();
            Expect(",");
            string to = Current.Text == "self" ? throw Error("NAME", title + ": the two binders need names of their own") : Name();
            Expect("|"); Expect("->"); Expect("{");
            int body = index;
            for (int nested = 1; nested != 0; index++)
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated migration block");
                nested += Current.Text == "{" ? 1 : Current.Text == "}" ? -1 : 0;
            }
            if (!mailMigrations.TryGetValue(key, out var blocks)) mailMigrations.Add(key, blocks = []);
            blocks.Add(new MailMigration(currentScope.Unit.Identity, reverse, header, from, to, start, body,
                $"Migrate_{key}_{blocks.Count.ToString(CultureInfo.InvariantCulture)}"));
        }

        private static bool SameFields(IReadOnlyList<Field> first, IReadOnlyList<Field> second) => first.Count == second.Count &&
            first.All(field => second.Any(other => other.Name == field.Name && other.Type == field.Type));

        private void ValidateMailMigrations(LocalActor actor)
        {
            if (!mailMigrations.TryGetValue(actor.Key, out var blocks)) return;
            IReadOnlyList<Field> own = actor.State?.Fields ?? [];
            Field? array = own.FirstOrDefault(field => StateArrayType(field.Type));
            for (int at = 0; at < blocks.Count; at++)
            {
                MailMigration block = blocks[at];
                SwitchScope(sourceByIdentity[block.Unit], block.Start);
                if (array is not null)
                    throw Error("STATE", $"{block.Title}: an actor with an array in its state cannot have one yet, and '{array.Name}' is an array");
                if (SameFields(block.Header, own))
                    throw Error("MIGRATION", block.Title + ": these are the actor's own fields, so there is nothing to migrate");
                if (blocks.Take(at).Any(known => known.Reverse == block.Reverse && SameFields(known.Header, block.Header)))
                    throw Error("MIGRATION", block.Title + ": two blocks name the same fields");
                bool Taken(string name) => name == "Integer" || FindEnum(name) is not null || currentScope.Imports.ContainsKey(name) ||
                    block.Header.Concat(own).Any(field => field.Name == name);
                if (block.From == block.To || Taken(block.From) || Taken(block.To))
                    throw Error("NAME", block.Title + ": the two binders need names of their own");
                // `old.field` is an ordinary member of a class that reads the stored values.
                classes.Add(SourceClass(block), MigrationSource(block, block.Reverse ? own : block.Header));
            }
        }

        private static string SourceClass(MailMigration block) => block.Identifier + "_source";

        private static Class MigrationSource(MailMigration block, IReadOnlyList<Field> fields)
        {
            var source = new Class(SourceClass(block), block.Unit, false) { StoredState = true };
            source.Fields.AddRange(fields.Select(field => new Field(field.Name, field.Type, true, false, false, "default!")));
            return source;
        }

        private void EmitStoredState(Class source)
        {
            string type = TypeIdentifier(source.Name);
            Line(0, $"internal sealed class {type}(object?[] values)");
            Line(0, "{");
            for (int at = 0; at < source.Fields.Count; at++)
            {
                Field field = source.Fields[at];
                string number = $"(long)values[{at}]!", text = $"(string)values[{at}]!";
                string read = field.Type == Int ? number : field.Type == Double ? DoubleOfBits(number) : field.Type == Bool ? number + " != 0" : field.Type == Text ? text :
                    field.Type.Option ? DecodeOption(field.Type, text) : field.Type.Targets ? text : field.Type.ActorReference ? $"SourceMailActorRef.OfId({number})" :
                    EnumOf(field.Type).Plain ? $"new({number})" : $"{TypeCode(field.Type)}.Decode({text})";
                Line(1, $"internal {(field.Type.Targets ? "string" : TypeCode(field.Type))} {FieldIdentifier(field.Name)} => {read};");
            }
            Line(0, "}");
        }

        private string DecodeOption(NominalType type, string text) => $"GuestStateCells.Decode<{TypeCode(type)}>({text}, {CellReader(type)})";
        private string EncodeOption(NominalType type, string code) => $"GuestStateCells.Encode<{TypeCode(type)}>({code}, {CellWriter(type)})";

        private string StoredCode(NominalType type, string code) => type == Int || type == Text ? code : type == Double ? DoubleBits(code) : type == Bool ? $"({code} ? 1L : 0L)" :
            type.Option ? EncodeOption(type, code) : type.ActorReference ? code + ".Id" : EnumOf(type).Plain ? code + ".Tag" : code + ".Encode()";

        // A start hook or a method it calls may replace a field's literal. An
        // upgrade runs neither, so such a literal is not what the field starts from.
        private HashSet<string> StartMayAssign(IReadOnlyDictionary<string, Method> helpers, params Method?[] starts)
        {
            var assigned = new HashSet<string>(StringComparer.Ordinal);
            var seen = new HashSet<Method>(ReferenceEqualityComparer.Instance);
            var work = new Stack<Method>(starts.OfType<Method>());
            while (work.TryPop(out Method? body))
            {
                if (!seen.Add(body)) continue;
                List<Token> source = sourceByIdentity[body.Unit].Tokens;
                for (int at = body.BodyStart; at + 1 < body.BodyEnd; at++)
                {
                    string next = source[at + 1].Text;
                    if (next == "(" && helpers.TryGetValue(source[at].Text, out Method? helper)) work.Push(helper);
                    if (at > 0 && source[at - 1].Text == "." && (next is "=" or "<-" or "++" or "--" ||
                        source[Math.Min(at + 2, source.Count - 1)].Text == "=")) assigned.Add(source[at].Text);
                }
            }
            return assigned;
        }

        private static bool LiteralField(Field field) => field.Type.Scalar && field.Default is not (null or "default!");

        private void EmitMailMigration(LocalActor actor, MailMigration block, HashSet<string> replaced)
        {
            IReadOnlyList<Field> own = actor.State?.Fields ?? [];
            var (source, target) = block.Reverse ? (own, block.Header) : (block.Header, own);
            string title = block.Title;
            method = new Method(block.Identifier, block.Unit, null, false, false, false, Void, [], block.BodyStart, block.BodyStart);
            inMigration = true;
            SwitchScope(sourceByIdentity[block.Unit], block.BodyStart);
            scopes.Clear(); localLoans.Clear(); callLoans.Clear(); callTemporaries.Clear(); loops.Clear(); exceptionalFlows.Clear();
            nextBinding = 0;
            selfBinding = null;
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            // A block holds only copies, so it has nothing to say in an ownership report.
            BorrowObserver? observer = borrowObserver;
            borrowObserver = null;
            Binding old = Bind(block.From, new NominalType(SourceClass(block)), false, false);
            Line(1, $"private static object?[] {block.Identifier}(object?[] values)");
            Line(1, "{");
            Line(2, $"var {old.Code} = new {TypeIdentifier(SourceClass(block))}(values);");
            Line(2, $"var built = new object?[{target.Count}];");
            int Find(IReadOnlyList<Field> fields, string name)
            {
                for (int at = 0; at < fields.Count; at++) if (fields[at].Name == name) return at;
                throw Error("MIGRATION", $"{title}: unknown actor field '{name}'");
            }
            var read = new HashSet<string>(StringComparer.Ordinal);
            var dropped = new HashSet<string>(StringComparer.Ordinal);
            var written = new HashSet<string>(StringComparer.Ordinal);
            while (!Take("}"))
            {
                if (Take("drop!"))
                {
                    if (!Take(block.From)) throw Error("MIGRATION", $"{title}: drop! takes a field of '{block.From}'");
                    Expect(".");
                    string field = Name();
                    _ = Find(source, field);
                    if (!dropped.Add(field)) throw Error("MIGRATION", $"{title}: field '{field}' is dropped twice");
                }
                else if (Take(block.To))
                {
                    Expect(".");
                    string field = Name();
                    int at = Find(target, field);
                    if (!written.Add(field)) throw MigrationError("E_UPGRADE_STATE_DUPLICATED", $"{title}: field '{field}' is assigned twice");
                    Expect("=");
                    foreach (string name in PureReads(block))
                    {
                        Field from = source[Find(source, name)];
                        if (from.Type.Targets) throw Error("MIGRATION", $"{title}: field '{name}' can only be carried");
                        if (dropped.Contains(name))
                            throw MigrationError("E_UPGRADE_STATE_DUPLICATED", $"{title}: field '{name}' is read after drop!");
                        read.Add(name);
                    }
                    NominalType type = target[at].Type;
                    Value value = Expression(expected: type);
                    RequireType(value, type);
                    Line(2, $"built[{at}] = {StoredCode(type, "(" + value.Code + ")")};");
                }
                else
                    throw MigrationError("E_UPGRADE_MIGRATE_IMPURE",
                        $"a migration block may only assign fields of '{block.To}' and drop! fields of '{block.From}'");
                Expect(";");
            }
            for (int at = 0; at < target.Count; at++)
            {
                Field field = target[at];
                if (written.Contains(field.Name)) continue;
                // A field keeps its value when both its name and its type agree.
                int from = dropped.Contains(field.Name) ? -1 : source.ToList().FindIndex(other => other.Name == field.Name && other.Type == field.Type);
                if (from >= 0)
                {
                    read.Add(field.Name);
                    Line(2, $"built[{at}] = values[{from}];");
                }
                else if (block.Reverse || !LiteralField(field) || replaced.Contains(field.Name))
                    throw MigrationError("E_UPGRADE_FIELD_UNSOURCED", $"{title}: field '{field.Name}' is neither assigned nor carried");
            }
            // Nothing disappears unless the source says so.
            foreach (Field field in source)
                if (!read.Contains(field.Name) && !dropped.Contains(field.Name))
                    throw MigrationError("E_UPGRADE_FIELD_UNDISPOSED", $"{title}: field '{field.Name}' is neither read nor carried; " +
                        $"use it or write 'drop! {block.From}.{field.Name};'");
            Line(2, "return built;");
            Line(1, "}");
            LeaveScope();
            borrowObserver = observer;
            inMigration = false;
        }

        private bool inMigration;

        // `PureReads` sees words, and a bare name can also be a function.
        private void RefuseInMigration()
        {
            if (inMigration) throw MigrationError("E_UPGRADE_MIGRATE_IMPURE", Impure);
        }

        /// <summary>The old fields that the expression at the current place reads.
        /// No call can be checked for effects here, so everything outside a short
        /// list of pure forms is refused before it is compiled.</summary>
        private List<string> PureReads(MailMigration block)
        {
            var reads = new List<string>();
            int nested = 0;
            bool pattern = false;
            for (int at = index; nested > 0 || tokens[at].Text is not (";" or "}"); at++)
            {
                string word = tokens[at].Text, next = tokens[Math.Min(at + 1, tokens.Count - 1)].Text;
                if (word.Length == 0) throw Error("SYNTAX", "unterminated migration block");
                if (word is "{" or "(") nested++;
                else if (word is "}" or ")") nested--;
                else if (word == "on") pattern = true;
                else if (word is "->" or "when") pattern = false;
                else if (!char.IsAsciiLetter(word[0]) && word[0] != '_')
                {
                    if (word is "|>" or "[" or "]") Deny(at);
                }
                else if (pattern)
                {
                    if (word == block.From || word == block.To) throw Error("NAME", "a pattern cannot rename a migration binder");
                }
                else if (word == block.From && next == "." && tokens[at + 2].Text is { } field &&
                    tokens[at + 3].Text is not ("." or "(" or "["))
                {
                    reads.Add(field);
                    at += 2;
                }
                else if (word == "Integer" && next == "." && tokens[at + 3].Text == "(" && !currentScope.Imports.ContainsKey(word)) at += 2;
                else if (word == "Some" && next == "(") { }
                else if (EnumConstant(at) is int last) at = last;
                else if (word is "if" or "ifnot" or "unless" or "then" or "elif" or "else" or "fi" or "match" or "over" or "end" or "true" or "false" or "not" or
                    "eq" or "neq" or "copy!" or "copy!!" or "_") { }
                // What is left is a name bound by a pattern, or one that is refused later: unbound, or a function.
                else if (word == block.From || word == block.To || next is "(" or "." || word is "self" or "await" or "spawn" or "emit" or
                    "task" or "new" or "pipe" or "try" || word.EndsWith('!')) Deny(at);
            }
            return reads;

            void Deny(int at)
            {
                index = at;
                throw MigrationError("E_UPGRADE_MIGRATE_IMPURE", Impure);
            }
        }

        // `Level.High`, or `levels.Level.High` through a module import: the place of its last token.
        private int? EnumConstant(int at)
        {
            string word = tokens[at].Text;
            if (tokens[at + 1].Text != ".") return null;
            if (currentScope.Imports.TryGetValue(word, out ResolvedSourceImport? imported) && imported.Import.Qualifies &&
                tokens[at + 3].Text == "." && enums.ContainsKey(sourceByIdentity[imported.TargetIdentity].Canonical(tokens[at + 2].Text))) return at + 4;
            return FindEnum(word) is null ? null : at + 2;
        }

        // ---- What the runtime compares ----

        private static string SourceName(string key) => Regex.Replace(key, "^u[0-9]+_", "");
        private string QualifiedName(string key, string unit) =>
            unit.Length != 0 && sourceByIdentity[unit].ModuleName is { } module ? module + "." + SourceName(key) : SourceName(key);

        // By name and by content, however deep: two programs can keep a name and
        // change what it means.
        private string Definition(NominalType type, int nested = 0)
        {
            if (nested > MaxDepth) throw Error("LIMIT", "type definition nesting");
            string text = DefinitionText(type, nested);
            // The innermost types are written first, so this stops layers that
            // name each other twice before they double many times.
            return text.Length <= MaximumDefinition ? text : throw Error("LIMIT", "type definition length");
        }

        private const int MaximumDefinition = 65_536;
        private string DefinitionText(NominalType type, int nested)
        {
            string Inner(NominalType inner) => Definition(inner, nested + 1);
            if (type.Enum)
            {
                EnumDeclaration declared = EnumOf(type);
                return $"enum {QualifiedName(declared.Key, declared.Unit)}{{" + string.Concat(declared.Variants.Select(variant => variant.Name + "(" +
                    string.Join(",", variant.Fields.Select(field => field.Name + ":" + Inner(field.Type))) + ");")) + "}";
            }
            if (type.ActorReference)
            {
                string key = type.Name["ActorRef:".Length..];
                return "ActorRef<" + QualifiedName(key, localActors.TryGetValue(key, out LocalActor? actor) ? actor.Unit : "") + ">";
            }
            if (type.Argument is { } argument)
                return type.Name + (type.Tuple ? type.Arity.ToString(CultureInfo.InvariantCulture) : "") + "<" + Inner(argument) + (type.Error is { } error ? "," + Inner(error) : "") + ">";
            // An interface value cannot be in a message or in state, so what implements it is not compared.
            return classes.TryGetValue(type.Name, out Class? owner)
                ? $"class {QualifiedName(owner.Name, owner.Unit)}{{" + string.Concat(owner.Fields.Select(field => field.Name + ":" + Inner(field.Type) + ";")) + "}"
                : type.Name;
        }

        /// <summary>What the runtime will compare, for a check before the program runs.</summary>
        internal IReadOnlyList<SourceActorContract> ActorContracts => [.. actorContracts.Values];
        private readonly Dictionary<string, SourceActorContract> actorContracts = new(StringComparer.Ordinal);

        private static string VersionIdentifier(string key) => "Version_" + key;

        // One per message type, or null if a message cannot be written down for another program.
        private string? MessageCode(NominalType type) => type.Scalar ? $"SourceActorMessage.Scalar(\"{type.Name}\")" :
            type.Enum ? $"SourceActorMessage.{(EnumOf(type).Plain ? "Tag" : "Cells")}<{TypeCode(type)}>()" :
            type is { Argument: null, Error: null } && classes.TryGetValue(type.Name, out Class? owner) && Storable(owner)
                ? $"SourceActorMessage.Cells<{TypeCode(type)}>()" : null;

        private void EmitMailVersion(LocalActor actor, string kind, string behavior)
        {
            HashSet<string> replaced = StartMayAssign(actor.Helpers, actor.Init, actor.Start);
            List<MailMigration> blocks = mailMigrations.GetValueOrDefault(actor.Key) ?? [];
            foreach (MailMigration block in blocks) EmitMailMigration(actor, block, replaced);
            string FieldCode(Field field, bool starts) => $"new(\"{field.Name}\", \"{Definition(field.Type)}\"{(starts ? ", true" : "")})";
            string OwnField(Field field) => FieldCode(field, LiteralField(field) && !replaced.Contains(field.Name)) + (field.Rebind ? "" : " { Fixed = true }");
            string Blocks(bool reverse) => "[" + string.Join(", ", blocks.Where(block => block.Reverse == reverse).Select(block =>
                $"new([{string.Join(", ", block.Header.Select(field => FieldCode(field, false)))}], {block.Identifier})")) + "]";
            string?[] messages = actor.Contracts.Keys.Select(MessageCode).ToArray();
            Parameter[] initial = (actor.Init?.Parameters ?? []).ToArray();
            SourceActorField Described(Field field, bool starts) => new(field.Name, Definition(field.Type), starts);
            IReadOnlyList<SourceActorField>[] Headers(bool reverse) => blocks.Where(block => block.Reverse == reverse)
                .Select(block => (IReadOnlyList<SourceActorField>)block.Header.Select(field => Described(field, false)).ToArray()).ToArray();
            actorContracts[actor.Key] = new(QualifiedName(actor.Key, actor.Unit), Enum.Parse<ActorKind>(kind[(kind.IndexOf('.') + 1)..]), actor.Serial,
                initial.Select(formal => Definition(formal.Type)).ToArray(),
                messages.Contains(null) ? null : actor.Contracts.Keys.Select(type => Definition(type)).ToArray(),
                (actor.State?.Fields ?? []).Select(field => Described(field, LiteralField(field) && !replaced.Contains(field.Name))).ToArray(),
                Headers(reverse: false), Headers(reverse: true));
            Line(1, $"internal static readonly SourceActorVersion {VersionIdentifier(actor.Key)} = new(\"{QualifiedName(actor.Key, actor.Unit)}\", {kind},");
            Line(2, $"{(actor.Serial ? "true" : "false")}, [{string.Join(", ", initial.Select(formal => $"\"{Definition(formal.Type)}\""))}],");
            Line(2, messages.Contains(null) ? "null," : $"[{string.Join(", ", messages)}],");
            Line(2, $"[{string.Join(", ", (actor.State?.Fields ?? []).Select(OwnField))}],");
            Line(2, "context =>");
            Line(2, "{");
            if (actor.State is { } storage)
            {
                Line(3, $"var actorState = new {TypeIdentifier(storage.Name)}(context);");
                Line(3, "actorState.RequireInitialized(context);");
            }
            Line(3, $"return {behavior};");
            Line(2, "},");
            Line(2, $"{FactoryIdentifier(actor.Key)}({string.Join(", ", initial.Select(_ => "default!"))}),");
            string end = $") {{ InitialNames = [{string.Join(", ", initial.Select(formal => $"\"{formal.Name}\""))}]{(actor.Durable ? ", Durable = true" : "")}{CodePlace(QualifiedName(actor.Key, actor.Unit))} }};";
            Line(2, $"{Blocks(reverse: false)}, {Blocks(reverse: true)}{(CanStartElsewhere(actor) ? "," : end)}");
            if (!CanStartElsewhere(actor)) return;
            if (initial.Length == 0) Line(2, $"static _ => {FactoryIdentifier(actor.Key)}(){end}");
            else
            {
                Line(2, "static text =>");
                Line(2, "{");
                Line(3, "ReadOnlySpan<char> cells = text;");
                Line(3, $"return {FactoryIdentifier(actor.Key)}({string.Join(", ", initial.Select(formal => ReadCell(formal.Type)))});");
                Line(2, "}" + end);
            }
        }

        // A rollout may start a new actor from another program. Its arguments go
        // there as a message would.
        private bool CanStartElsewhere(LocalActor actor) => (actor.Init?.Parameters ?? []).All(formal => Storable(formal.Type));

        /// <summary>The last arguments of a spawn. One writes the init arguments
        /// down if they are needed, the other tells which customer, or whatever an
        /// argument names, the actor belongs to.</summary>
        private string InitialCode(LocalActor actor, IReadOnlyList<string> arguments)
        {
            if (!CanStartElsewhere(actor)) return "";
            Parameter[] formals = (actor.Init?.Parameters ?? []).ToArray();
            string written = string.Concat(formals.Zip(arguments, (formal, code) => WriteCell(formal.Type, code) + " "));
            string initial = written.Length == 0 ? ", static () => \"\"" : $", () => {{ var cells = new StringBuilder(); {written}return cells.ToString(); }}";
            string keys = string.Concat(Enumerable.Range(0, formals.Length).Where(at => formals[at].Type == Int || formals[at].Type == Text)
                .Select(at => $"{at + 1} => SourceActorVersion.Key({arguments[at]}), "));
            return keys.Length == 0 ? initial : initial + $", key: at => at switch {{ {keys}_ => null }}";
        }

        private void EmitMailVersions()
        {
            if (mailActorKeys.Count == 0 && httpActors.Count == 0) return;
            Line(0, "public static class ProgramActors");
            Line(0, "{");
            Line(1, $"public static IReadOnlyList<SourceActorVersion> Versions {{ get; }} = [{string.Join(", ", localActors.Values
                .Where(actor => actor.Mail is not null).Select(actor => "NominalProgram." + VersionIdentifier(actor.Key)))}];");
            if (httpActors.Count != 0)
            {
                Line(1, "public static IReadOnlyList<SourceHttpVersion> HttpVersions { get; } =");
                Line(1, "[");
                foreach (HttpActor actor in httpActors.Values)
                {
                    string name = "\"" + System.Text.Json.JsonEncodedText.Encode(actor.Key) + "\"";
                    HashSet<string> replaced = StartMayAssign(actor.Helpers, actor.OnStart);
                    SourceActorField[] known = [.. (actor.State?.Fields ?? []).Select(field =>
                        new SourceActorField(field.Name, Definition(field.Type), !replaced.Contains(field.Name)))];
                    string fields = string.Join(", ", known.Select(field => $"new(\"{field.Name}\", \"{field.Type}\"{(field.Starts ? ", true" : "")})"));
                    actorContracts[actor.Key] = new(actor.Key, actor.Isolated ? ActorKind.Private : ActorKind.Shared, actor.Serial, [],
                        SourceActorContract.Requests(actor.Unary), known, [], []);
                    Line(2, $"new({name}, ActorKind.{(actor.Isolated ? "Private" : "Shared")}, {(actor.Serial ? "true" : "false")}, " +
                        $"{(actor.Unary ? "true" : "false")}, [{fields}], static () => NominalProgram.BindHttpActor({name})) {{ {CodePlace(actor.Key)[2..]} }},");
                }
                Line(1, "];");
            }
            Line(0, "}");
        }
    }
}

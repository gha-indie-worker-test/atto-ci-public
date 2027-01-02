namespace Ores.Net.Compiler;

// Protocols: conversations of several steps with an actor
// (atto-spec language/actor-protocol-typestate-v1.md).
//
// `spawn` of an actor that implements a protocol gives a handle instead of an `ActorRef`.
// The handle has one owner, and its type names the state of the conversation. So only the
// owner can send the next step, and the compiler knows which steps are allowed.
//
// A protocol is expanded into ordinary declarations, whose names contain a letter that no
// program can write. Here it is shown as `|`. For an actor `A`:
//
// - `A|Opened` is the handle in the state `Opened`, a class that holds the reference;
// - `A||start` spawns the actor and gives the first handle;
// - `A|Opened|Read` takes the handle and a message, awaits the answer, and gives an
//   `A|Opened|Read|step`: the answer and the next handle. A step that fails gives no
//   handle, so it stops the actor;
// - `A|Closed||complete` and `A|Opened||abort` take the last handle and stop the actor.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // A letter for C#, and for no Atto name.
        private const char Mark = '\u01c0';
        private const int MaxProtocolStates = 64, MaxProtocolSteps = 256;

        private sealed record ProtocolStep(string From, string Message, string MessageType, string To, string Reply);

        private sealed record Protocol(string Name, string Initial, SortedDictionary<string, bool> States, List<ProtocolStep> Steps);

        /// <summary>A handle, or with a message the result of a step.</summary>
        private sealed record ProtocolPart(string Actor, string State, string? Message, Protocol Protocol);

        /// <summary>The protocol of an actor, by the key of the actor.</summary>
        private readonly Dictionary<string, Protocol> protocolActors = new(StringComparer.Ordinal);

        /// <summary>The handles and the results of steps, by the key of their class.</summary>
        private readonly Dictionary<string, ProtocolPart> protocolParts = new(StringComparer.Ordinal);

        private bool InProtocolCode => method?.Name.Contains(Mark) == true;

        private FormatException ProtocolError(string code, string detail) => Error("PROTOCOL", $"E_PROTOCOL_{code}: {detail}");

        private void ExpandProtocols()
        {
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                index = scope.Tokens.FindIndex(token => token.Text.Contains(Mark) && !token.Text.StartsWith('"'));
                if (index >= 0) throw Error("NAME", "expected an unreserved source identifier");
                index = 0;
                // An actor may come before the protocol it implements.
                var declared = new Dictionary<string, Protocol>(StringComparer.Ordinal);
                for (int at = 0; at < tokens.Count; at++)
                {
                    if (tokens[at].Text != "define" || tokens[at + 1].Text is not ("pub" or "protocol")) continue;
                    index = at + (tokens[at + 1].Text == "pub" ? 2 : 1);
                    if (!Take("protocol")) continue;
                    Protocol protocol = ReadProtocol();
                    if (!declared.TryAdd(protocol.Name, protocol)) throw Error("DUPLICATE", "protocol " + protocol.Name);
                    int from = at > 0 && tokens[at - 1].Text == "pub" ? at - 1 : at;
                    tokens.RemoveRange(from, index - from);
                    at = from - 1;
                }
                var made = new List<Token>();
                for (int at = 0; at < tokens.Count; at++)
                    if (tokens[at].Text == "implements" && at > 1 && tokens[at - 2].Text == "actor")
                        at = ExpandProtocolActor(at, declared, made) - 1;
                // A module keeps its own `end` last.
                int last = tokens.Count - 1, start = tokens.FindIndex(token => token.Text == "define");
                if (start >= 0 && ModuleEnd(tokens, start, out _) == last) last--;
                tokens.InsertRange(last, made);
            }
            SwitchScope(entryScope);
        }

        // Gives the place after the actor. It moves behind the other declarations, because its
        // contract reads the classes of its messages.
        private int ExpandProtocolActor(int at, Dictionary<string, Protocol> declared, List<Token> made)
        {
            index = at - 1;
            string actor = Name();
            int first = at - 2;
            while (tokens[first - 1].Text is "isolated" or "shared" or "serial" or "unary" or "durable" or "persistent" or "untrusted") first--;
            if (tokens[first..(at - 2)].Any(token => token.Text is not ("shared" or "serial")))
                throw Error("TYPE", "E_TYPE: an actor with a protocol is `define actor` or `define serial actor`");
            Expect("implements");
            if (!declared.TryGetValue(Name(), out Protocol? protocol))
                throw Error("TYPE", $"E_TYPE: actor {actor} implements a protocol that this file does not declare");
            if (Current.Text != "as")
                throw Error("TYPE", "E_TYPE: the protocol already says what the actor receives and sends");
            if (!protocolActors.TryAdd(currentScope.Canonical(actor), protocol)) throw Error("DUPLICATE", "actor " + actor);
            foreach (string state in protocol.States.Keys)
                protocolParts.Add(currentScope.Canonical($"{actor}{Mark}{state}"), new ProtocolPart(actor, state, null, protocol));
            foreach (ProtocolStep step in protocol.Steps)
                protocolParts.Add(currentScope.Canonical($"{actor}{Mark}{step.From}{Mark}{step.Message}{Mark}step"),
                    new ProtocolPart(actor, step.From, step.Message, protocol));
            (string formals, string given) = ProtocolArguments(index);
            Token here = tokens[at - 1];
            List<Token> expanded = [.. ProtocolSource(actor, protocol, formals, given)
                .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(word => here with { Text = word })];
            // One client takes one step at a time, so the turns are serial anyway.
            string contract = $"receives {ProtocolMail(index) ?? string.Join(" | ", protocol.Steps.Select(step => step.MessageType).Distinct())} " +
                $"sends {string.Join(" | ", protocol.Steps.Select(step => step.Reply).Distinct())}";
            tokens.RemoveRange(at, 2);
            tokens.InsertRange(at, contract.Split(' ').Select(word => here with { Text = word }));
            tokens.RemoveRange(first, at - 2 - first);
            tokens.Insert(first, here with { Text = "serial" });
            while (tokens[first].Text != "define") first--;
            if (first > 0 && tokens[first - 1].Text == "pub") first--;
            int end = tokens.FindIndex(first, token => token.Text == "as") + 1;
            for (int open = 1, braces = 0; open != 0 && tokens[end].Text.Length != 0; end++)
            {
                braces += tokens[end].Text switch { "{" => 1, "}" => -1, _ => 0 };
                if (braces == 0) open += tokens[end].Text switch { "as" => 1, "end" => -1, _ => 0 };
            }
            made.AddRange(tokens[first..end]);
            made.AddRange(expanded);
            tokens.RemoveRange(first, end - first);
            return first;
        }

        // The messages in `receive(ActorMail<...> mail)`, in the order of the source.
        private string? ProtocolMail(int body)
        {
            for (int at = body + 1, nested = 0; tokens[at].Text.Length != 0; at++)
            {
                string word = tokens[at].Text;
                if (word == "{") nested++;
                else if (word == "}") nested--;
                else if (nested == 0 && word is "end" or "define") return null;
                if (nested != 0 || word != "receive" || tokens[at + 1].Text != "(") continue;
                int mail = at + (NameFirst(tokens, at + 2) ? 4 : 2), close = mail + 2;
                if (tokens[mail].Text != "ActorMail" || tokens[mail + 1].Text != "<") return null;
                for (int open = 1; tokens[close].Text.Length != 0; close++)
                    if ((open += tokens[close].Text switch { "<" => 1, ">" => -1, _ => 0 }) == 0) break;
                return string.Join(' ', tokens[(mail + 2)..close].Select(token => token.Text));
            }
            return null;
        }

        // The formals of `init`, which `spawn` passes on, and their names.
        private (string Formals, string Given) ProtocolArguments(int body)
        {
            int nested = 0;
            for (int at = body + 1; tokens[at].Text.Length != 0; at++)
            {
                string word = tokens[at].Text;
                if (word == "{") nested++;
                else if (word == "}") nested--;
                else if (nested == 0 && word is "end" or "define") break;
                if (nested != 0 || word != "init" || tokens[at + 1].Text != "(") continue;
                int close = at + 1;
                for (int open = 0; ; close++)
                {
                    open += tokens[close].Text switch { "(" => 1, ")" => -1, _ => 0 };
                    if (open == 0 || tokens[close].Text.Length == 0) break;
                }
                // A name comes before its `:` or last.
                var names = new List<string>();
                for (int word_at = at + 2, generic = 0; word_at < close; word_at++)
                {
                    generic += tokens[word_at].Text switch { "<" or "(" => 1, ">" or ")" => -1, _ => 0 };
                    if (generic != 0) continue;
                    if (tokens[word_at + 1].Text == ":") names.Add(tokens[word_at].Text);
                    else if (tokens[word_at + 1].Text == "," || word_at + 1 == close)
                    {
                        int start = word_at;
                        while (start > at + 2 && tokens[start - 1].Text is not ("," or ":")) start--;
                        if (tokens[start - 1].Text != ":") names.Add(tokens[word_at].Text);
                    }
                }
                return (string.Join(' ', tokens[(at + 2)..close].Select(token => token.Text)), string.Join(" , ", names));
            }
            return ("", "");
        }

        private static string ProtocolSource(string a, Protocol protocol, string formals, string given)
        {
            const char M = Mark;
            var source = new System.Text.StringBuilder($$"""
                susp fnc {{a}}{{M}}{{M}}start ( {{formals}} ) : {{a}}{{M}}{{protocol.Initial}} {
                  val actor{{M}} = await spawn {{a}} ( {{given}} ) ;
                  return new {{a}}{{M}}{{protocol.Initial}} ( actor{{M}} ) ; }

                """);
            foreach (var (state, last) in protocol.States)
                source.Append($$"""
                    define class {{a}}{{M}}{{state}} as pub val ActorRef < {{a}} > actor{{M}} ; end
                    fnc {{a}}{{M}}{{state}}{{M}}{{M}}{{(last ? "complete" : "abort")}} ( rebind {{a}}{{M}}{{state}} from{{M}} ) : void {
                      stop! from{{M}} . actor{{M}} ; return ; }

                    """);
            foreach (ProtocolStep step in protocol.Steps)
            {
                string name = $"{a}{M}{step.From}{M}{step.Message}";
                source.Append($$"""
                    define class {{name}}{{M}}step as pub let {{step.Reply}} answer{{M}} ; pub let {{a}}{{M}}{{step.To}} next{{M}} ; end
                    susp fnc {{name}} ( rebind {{a}}{{M}}{{step.From}} from{{M}} , rebind {{step.MessageType}} message{{M}} )
                      : Result < {{name}}{{M}}step , RequestError > {
                      val actor{{M}} = from{{M}} . actor{{M}} ;
                      val result{{M}} = await actor{{M}} . request ( take! message{{M}} ) ;
                      if result{{M}} . is_err ( ) do stop! actor{{M}} ; fi
                      val answer{{M}} = ( take! result{{M}} ) ? ;
                      return Ok ( new {{name}}{{M}}step ( take! answer{{M}} , new {{a}}{{M}}{{step.To}} ( actor{{M}} ) ) ) ; }

                    """);
            }
            return source.ToString();
        }

        private List<string> ProtocolNames()
        {
            var names = new List<string>();
            do
            {
                names.Add(Current.Text is "String" or "int" or "bool" ? tokens[index++].Text : Take("string") ? "String" : Name());
                if (Take(".")) names[^1] = Name();
            } while (Take(","));
            if (names.Distinct(StringComparer.Ordinal).Count() != names.Count) throw ProtocolError("HEADER_MISMATCH", "a type is listed twice");
            return names;
        }

        // After `protocol`.
        private Protocol ReadProtocol()
        {
            string name = Name();
            List<string>? sends = null, receives = null;
            if (Take("sends"))
            {
                sends = ProtocolNames();
                Expect("receives");
                receives = ProtocolNames();
            }
            Expect("as"); Expect("initial");
            var protocol = new Protocol(name, Name(), new(StringComparer.Ordinal), []);
            Take(";");
            while (!Take("end"))
            {
                bool last = Take("terminal");
                Expect("state");
                string state = Name();
                if (last) Take(";");
                else
                {
                    Expect("as");
                    last = Take("terminal");
                    while (!last && Take("on")) ReadProtocolStep(protocol, state);
                    if (!Take("end"))
                        throw ProtocolError("STATE", $"state {state} is either terminal or has steps `on M -> S replies R`");
                }
                if (!protocol.States.TryAdd(state, last)) throw ProtocolError("STATE", $"state {state} is declared twice");
                if (protocol.States.Count > MaxProtocolStates || protocol.Steps.Count > MaxProtocolSteps)
                    throw ProtocolError("BUDGET", "a protocol has at most 64 states and 256 steps");
            }
            CheckProtocol(protocol, sends, receives);
            return protocol;
        }

        private void ReadProtocolStep(Protocol protocol, string state)
        {
            // An imported message is `M.M` by now.
            string message = Name(), type = message;
            if (Take(".")) { message = Name(); type += " . " + message; }
            Expect("->");
            string to = Name();
            Expect("replies");
            var reply = new List<string>();
            for (int nested = 0; nested != 0 || Current.Text is not (";" or "on" or "end" or ""); index++)
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated protocol");
                nested += Current.Text switch { "<" or "(" => 1, ">" or ")" => -1, _ => 0 };
                reply.Add(Current.Text == "string" ? "String" : Current.Text);
            }
            Take(";");
            if (reply.Count == 0) throw Error("SYNTAX", "a step names the type of its answer after `replies`");
            if (protocol.Steps.Exists(step => step.From == state && step.Message == message))
                throw ProtocolError("STATE", $"state {state} has two steps for {message}");
            protocol.Steps.Add(new ProtocolStep(state, message, type, to, string.Join(' ', reply)));
        }

        private void CheckProtocol(Protocol protocol, List<string>? sends, List<string>? receives)
        {
            if (!protocol.States.TryGetValue(protocol.Initial, out bool ended) || ended)
                throw ProtocolError("STATE", $"{protocol.Name} must start in a declared state that has steps, not in {protocol.Initial}");
            foreach (ProtocolStep step in protocol.Steps)
            {
                if (!protocol.States.ContainsKey(step.To)) throw ProtocolError("STATE", $"{step.Message} leads to the unknown state {step.To}");
                if (protocol.Steps.Exists(other => other.Message == step.Message && other.Reply != step.Reply))
                    throw ProtocolError("REPLY_MISMATCH", $"{step.Message} has one type of answer in every state");
            }
            // Every state can be reached, and from every state the conversation can end.
            HashSet<string> Grow(IEnumerable<string> from, bool back)
            {
                var found = new HashSet<string>(from, StringComparer.Ordinal);
                while (protocol.Steps.Count(step => found.Contains(back ? step.To : step.From) && found.Add(back ? step.From : step.To)) != 0) { }
                return found;
            }
            HashSet<string> reached = Grow([protocol.Initial], back: false),
                ending = Grow(protocol.States.Where(state => state.Value).Select(state => state.Key), back: true);
            foreach (string state in protocol.States.Keys)
            {
                if (!reached.Contains(state)) throw ProtocolError("STATE", $"state {state} cannot be reached");
                if (!ending.Contains(state)) throw ProtocolError("STATE", $"a conversation in state {state} can never end");
            }
            if (sends is null) return;
            if (!protocol.Steps.Select(step => step.Message).ToHashSet().SetEquals(sends) ||
                !protocol.Steps.Select(step => step.Reply.Split(' ')[^1]).ToHashSet().SetEquals(receives!))
                throw ProtocolError("HEADER_MISMATCH", "`sends` and `receives` list exactly the messages and answers of the steps");
        }

        private FormatException WrongAnswer(NominalType message) =>
            ProtocolError("REPLY_MISMATCH", $"{PlainName(message.Name)} does not ask for the answer of its step");

        // The handler takes every message of the protocol, and each asks for the answer of its step.
        private void CheckProtocolActors()
        {
            foreach (var (key, protocol) in protocolActors)
            {
                LocalActor actor = localActors[key];
                SwitchScope(sourceByIdentity[actor.Unit], actor.Receive.BodyStart);
                var messages = new HashSet<NominalType>();
                foreach (ProtocolStep step in protocol.Steps)
                {
                    string name = currentScope.Canonical($"{PlainName(key)}{Mark}{step.From}{Mark}{step.Message}");
                    NominalType message = functions[name].Parameters[1].Type;
                    messages.Add(message);
                    if (MailReply(message) != classes[name + Mark + "step"].Fields[0].Type) throw WrongAnswer(message);
                }
                if (!messages.SetEquals(actor.Contracts.Keys))
                    throw Error("TYPE", $"E_TYPE: receive of {PlainName(key)} takes exactly the messages of {protocol.Name}");
            }
        }

        // After `ProtocolHandle`.
        private NominalType ReadProtocolHandle()
        {
            const string Needed = "E_TYPE: write ProtocolHandle<Actor, Protocol, State>";
            Expect("<");
            string actor = Name();
            if (Current.Text != ",") throw Error("TYPE", Needed);
            Expect(",");
            string named = Name();
            if (Current.Text != ",") throw Error("TYPE", Needed);
            Expect(",");
            string state = Name();
            Expect(">");
            if (!protocolActors.TryGetValue(currentScope.Canonical(actor), out Protocol? protocol))
                throw Error("TYPE", $"E_TYPE: no actor {actor} of this file implements a protocol");
            if (protocol.Name != named) throw Error("TYPE", $"E_TYPE: actor {actor} implements {protocol.Name}, not {named}");
            if (!protocol.States.ContainsKey(state)) throw ProtocolError("STATE", $"protocol {named} has no state {state}");
            return new NominalType(currentScope.Canonical($"{actor}{Mark}{state}"));
        }

        private bool HoldsHandle(NominalType? type) => type is not null &&
            (protocolParts.ContainsKey(type.Name) || HoldsHandle(type.Argument) || HoldsHandle(type.Error));

        private string DescribeHandle(NominalType type) => protocolParts.GetValueOrDefault(type.Name) is { Message: null } part
            ? $"ProtocolHandle<{part.Actor}, {part.Protocol.Name}, {part.State}>" : DescribeType(type);

        // A handle is a local value, a parameter or a result. Nothing else may keep it,
        // because nothing else has to finish it.
        private void RefuseKeptHandles(NominalType type)
        {
            if (protocolParts.Count == 0 || type.Argument is null) return;
            if (type.Name is not ("Result" or "Option" or "Future") && (HoldsHandle(type.Argument) || HoldsHandle(type.Error)))
                throw ProtocolError("HANDLE", $"a protocol handle cannot be kept in {(type.IsTuple ? "a tuple" : type.Name)}");
            RefuseKeptHandles(type.Argument);
            if (type.Error is not null) RefuseKeptHandles(type.Error);
        }

        private void RefuseHandleFields(string owner, IEnumerable<Field> fields)
        {
            if (protocolParts.Count == 0 || protocolParts.ContainsKey(owner)) return;
            if (fields.FirstOrDefault(field => HoldsHandle(field.Type)) is { } field)
                throw ProtocolError("HANDLE", $"field {field.Name} of {PlainName(owner)} cannot keep a handle");
        }

        private string? UnfinishedProtocol(NominalType type) => !protocolParts.TryGetValue(type.Name, out ProtocolPart? part) ? null
            : part.Message is null ? "E_PROTOCOL_TERMINAL_INCOMPLETE: a conversation must be completed or aborted"
            : "E_PROTOCOL_REPLY_REQUIRED: the answer and the next handle must be bound";

        private bool MustFinish(NominalType type) => protocolParts.Count != 0 && MustUse(type)?.StartsWith("E_PROTOCOL", StringComparison.Ordinal) == true;

        // A function that only looks at the handle it is given would lose it.
        private void RequireKeptHandles(Method declaration)
        {
            if (InProtocolCode) return;
            foreach (Parameter parameter in declaration.Parameters)
                if (parameter.Mode != ParameterMode.Take && MustFinish(parameter.Type))
                    throw Error("PROTOCOL", $"{MustUse(parameter.Type)}, and the body does not keep parameter {parameter.Name}");
        }

        // A kept call that nobody awaits never gives its handle back.
        private string? LosesHandle(Method target) => !target.Suspend || MustUse(target.Result) is not null ? null
            : target.Parameters.FirstOrDefault(parameter => MustFinish(parameter.Type)) is not { } parameter ? null
            : $"{MustUse(parameter.Type)}: await the call that takes parameter {parameter.Name} where it is made";

        // The first scope of each `try` body around this place that catches every error.
        // The code after the catch sees what is outside.
        private readonly List<(int Scope, HashSet<Binding> Replaced)> tryScopes = [];

        private bool CatchesErrors(int body)
        {
            int After(int at)
            {
                for (int nested = 1; nested != 0 && tokens[at].Text.Length != 0; at++)
                    nested += tokens[at].Text switch { "{" => 1, "}" => -1, _ => 0 };
                return at;
            }
            for (int at = After(body); tokens[at].Text == "catch";)
            {
                if (tokens[++at].Text != "(" || tokens[at + 2].Text == ")" || tokens[at + 1].Text == "Error") return true;
                while (tokens[at].Text is not ("{" or "")) at++;
                at = After(at + 1);
            }
            return false;
        }

        // An exception may leave a thread handle behind, but not a conversation. What the code
        // after a catch can still see may be finished there, unless the body replaced it: to the
        // catch, its old value has moved. No catch stops a `raise!`.
        private void RequireFinished(bool raises)
        {
            if (protocolParts.Count == 0 || InProtocolCode) return;
            (int outside, HashSet<Binding>? replaced) = raises ? default : tryScopes.LastOrDefault();
            foreach (Binding binding in scopes.Skip(outside).SelectMany(scope => scope.Values).Concat(replaced ?? []))
                if (binding.Pending && binding.DeclaredOwner && MustFinish(binding.Type))
                    throw Error("PROTOCOL", $"{MustUse(binding.Type)} before the exception, and `{binding.Name}` is not");
        }

        // Only its start function spawns an actor with a protocol. Another file would get an
        // `ActorRef`, and could send without a handle. After the name of the actor.
        private Value ProtocolSpawn(string key)
        {
            string start = key + Mark + Mark + "start";
            if (!functions.TryGetValue(start, out Method? target) || target.Unit != currentScope.Unit.Identity)
                throw ProtocolError("SPAWN", $"only the file that declares {PlainName(key)} can spawn it");
            if (inStateGuard) throw Error("EFFECT", "actor spawn cannot run under a state guard");
            Value started = Call(target, "NominalProgram.", null);
            if (Current.Text == "with") throw ProtocolError("SPAWN", "an actor with a protocol is spawned without options");
            return started;
        }

        // `h.call(M(...))`, `h.complete_protocol()` and `h.abort_protocol()`.
        private Value ProtocolMember(Value handle, string member)
        {
            ProtocolPart part = protocolParts[handle.Type.Name];
            if (part.Message is not null)
                throw Error("TYPE", "E_TYPE: bind a step with `val (answer, next) = ...`");
            if (handle.Binding is null || handle.Path.Length != 0) throw Error("TYPE", "E_TYPE: give the protocol handle a name first");
            if (inStateGuard || InStageActor) throw Error("EFFECT", "a conversation cannot go on under a state guard or in a stream");
            borrowObserver?.Unavailable("a conversation requires its own ownership graph");
            Expect("(");
            handle = ConsumeIntrinsicReceiver(handle);
            evaluatedEffects++;
            if (member is "complete_protocol" or "abort_protocol")
            {
                Expect(")");
                if (!functions.TryGetValue(handle.Type.Name + Mark + Mark + member[..^"_protocol".Length], out Method? finish))
                    throw member == "complete_protocol"
                        ? ProtocolError("TERMINAL_INCOMPLETE", $"state {part.State} of {part.Actor} is not terminal")
                        : ProtocolError("STATE", $"{part.Actor} is in its terminal state {part.State}: use complete_protocol()");
                UseMember(finish);
                return new Value(Void, Access.Value, $"NominalProgram.{CallableCode(finish)}({handle.Code})");
            }
            if (member != "call")
                throw Error("TYPE", "E_TYPE: a protocol handle has call(message), complete_protocol() and abort_protocol()");
            Value message = Expression();
            Method? step = part.Protocol.Steps.Where(step => step.From == part.State)
                .Select(step => functions[handle.Type.Name + Mark + step.Message])
                .FirstOrDefault(step => step.Parameters[1].Type == message.Type);
            if (step is null)
                throw ProtocolError("ILLEGAL_MESSAGE_STATE", $"{PlainName(DescribeType(message.Type))} is not allowed in state {part.State} of {part.Actor}");
            message = CheckArgument(message, message.Type, ParameterMode.ImplicitTake);
            Expect(")");
            UseMember(step);
            // The arguments are ready now, and the step starts when it is awaited.
            return new Value(new NominalType("Future", step.Result), Access.Owned,
                $"Ores.Net.Runtime.Http.SourceTaskReady<{TypeCode(step.Result)}>.WhenTaken(({handle.Code}, {message.Code}), " +
                $"static given => NominalProgram.{CallableCode(step)}(given.Item1, given.Item2))", Writable: true, StartedCall: true);
        }

        // `val (answer, next) = step;`
        private void BindStep(Value step, List<string> names, bool mutable, int indentation)
        {
            if (names.Count != 2 || names[0] == names[1])
                throw Error("TYPE", "E_TYPE: bind a step with `val (answer, next) = ...`, both names different");
            step = ConsumeIntrinsicReceiver(step);
            string whole = "__step_" + nextBinding++;
            Line(indentation, $"var {whole} = {step.Code};");
            foreach (var (name, field) in names.Zip(classes[step.Type.Name].Fields))
            {
                Binding part = Bind(name, field.Type, owner: field.Type.Owned, mutable: mutable, writable: field.Type.Owned && !field.Type.Shared);
                Line(indentation, $"{TypeCode(field.Type)} {part.Code} = {whole}.{FieldIdentifier(field.Name)};");
            }
        }
    }
}

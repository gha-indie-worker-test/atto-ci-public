using Ores.Net.Compiler;

internal static class OwnedNominalChannelImmediateTests
{
    private static void Reject(string source, string diagnostic)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException failure) when (failure.Message.Contains(diagnostic, StringComparison.Ordinal)) { return; }
        throw new Exception("Expected source channel rejection " + diagnostic);
    }

    internal static void Run()
    {
        string generated = OresStructuredParser.EmitOwnedNominalCSharp("""
            pub susp fnc main() -> int {
                val ch = Channel<Array<int>>.bounded(1);
                val payload = Array.of(42);
                val result = try writech ch, take! payload;
                do match<void> result over
                    on Accepted -> { return 0; }
                    on Full(recovered) -> { writech ch, take! recovered; return 0; }
                    on Closed(recovered) -> { return recovered.size; }
                end
            }
            """);
        if (!generated.Contains(".TryWriteImmediate(", StringComparison.Ordinal) ||
            !generated.Contains(".TakePayload(SourceChannelWriteKind.Full)", StringComparison.Ordinal) ||
            !generated.Contains(".TakePayload(SourceChannelWriteKind.Closed)", StringComparison.Ordinal))
            throw new Exception("Channel probe did not emit affine owner recovery");

        Reject("""
            pub susp fnc main() -> int {
                val ch = Channel<Array<int>>.bounded(1);
                val payload = Array.of(42);
                val result = try writech ch, take! payload;
                return payload.size;
            }
            """, "NET_NOMINAL_MOVED");
        Reject("""
            pub susp fnc main() -> int {
                val ch = Channel<Array<int>>.bounded(1);
                val result = try writech ch, Array.of(42);
                do match<void> result over
                    on Accepted -> { return 0; }
                    on Full(owner) -> { return owner.size; }
                end
            }
            """, "NET_NOMINAL_MATCH");
        Reject("""
            pub susp fnc main() -> int {
                val ch = Channel<Array<int>>.bounded(1);
                val result = try writech ch, Array.of(42);
                do match<void> result over
                    on Accepted -> {}
                    on Full(owner) -> {}
                    on Closed(owner) -> {}
                end
                do match<void> result over
                    on Accepted -> { return 0; }
                    on Full(owner) -> { return 1; }
                    on Closed(owner) -> { return 2; }
                end
            }
            """, "NET_NOMINAL_MOVED");
        Reject("""
            define class Work implements UnaryRequest<int> as
                pub val int n;
            end
            define serial actor Bad receives Work sends int as
                state { let int required; }
                init() using state.write {
                    self.handle_state(critical-write |s| -> {});
                }
                receive(ActorMail<Work> mail): void using state.read {
                    val int value = self.handle_state(critical-read |s| -> s.required);
                    mail.respond_with(value).unwrap();
                }
            end
            pub susp fnc main() -> int {
                val bad = await spawn Bad();
                stop! bad;
                await bad.get_done();
                return 0;
            }
            """, "NET_NOMINAL_INIT");
        const string bounded = """
            define serial actor Sink as
              mailbox{capacity: 2, overflow: #reject}
              receive(ActorMail<int> mail) -> void { return; }
            end
            pub susp fnc main() -> int {
              val sink = await spawn Sink();
              val accepted = sink.try_send_result(42);
              stop! sink;
              await sink.get_done();
              if accepted.is_ok() do return 42; fi
              return 0;
            }
            """;
        if (!OresStructuredParser.EmitOwnedNominalCSharp(bounded).Contains("mailboxCapacity: 2", StringComparison.Ordinal))
            throw new Exception("Declared mailbox capacity missing at spawn");
        foreach (string field in new[] { "let", "val", "var" })
            Reject(bounded.Replace("receive(ActorMail", field + " int count = 0; receive(ActorMail"), "E_ACTOR_FIELD");
        Reject(bounded.Replace("capacity: 2", "capacity: 2, capacity: 1"), "E_MAILBOX");

        const string mail = """
            define class Ping implements UnaryRequest<int> as
              pub val int n;
            end
            define class Probe implements UnaryRequest<bool> as
              pub val bool enabled;
            end
            define serial actor Reader receives Ping | Probe sends int | bool as
              state { let int count = 0; }
              init() using state.write {}
              receive(ActorMail<Ping | Probe> mail): void using state.read {
                do match mail.value over
                  on is Ping as val request -> { mail.respond_with(request.n).unwrap(); }
                  on is Probe as val request -> { mail.respond_with(request.enabled).unwrap(); }
                end
              }
            end
            pub susp fnc main() -> int {
              val reader = await spawn Reader();
              val first = await reader.request(new Ping(42));
              val second = await reader.request(new Probe(true));
              stop! reader;
              await reader.get_done();
              if !second.unwrap() do return 1; fi
              return first.unwrap();
            }
            """;
        string aliases = mail.Replace("reader.request(", "reader.ask(").Replace("mail.respond_with(", "mail.reply(");
        OresStructuredParser.EmitOwnedNominalCSharp(aliases);
        string timed = aliases.Replace("ask(new Ping(42))", "ask(new Ping(42), timeout_ms: 5000)");
        if (!OresStructuredParser.EmitOwnedNominalCSharp(timed).Contains("5000", StringComparison.Ordinal))
            throw new Exception("Dropped ask deadline");
        Reject(timed.Replace("timeout_ms: 5000", "timeout_ms: true"), "NET_NOMINAL_TYPE");
        Reject(timed.Replace("timeout_ms: 5000", "5000"), "timeout_ms");
        Reject(aliases.Replace("reply(request.n)", "reply(false)"), "NET_NOMINAL_TYPE");
        Reject(aliases.Replace("new Ping(42)", "42"), "NET_NOMINAL_ACTOR");
        string dispatch = OresStructuredParser.EmitOwnedNominalCSharp(mail);
        if (!dispatch.Contains(".Is<", StringComparison.Ordinal) ||
            !dispatch.Contains(".Value<", StringComparison.Ordinal))
            throw new Exception("missing typed actor dispatch");
        OresStructuredParser.EmitOwnedNominalCSharp(mail.Replace("on is ", "is ").Replace("as val ", "as "));
        Reject(mail.Replace("as val request", "as request"), "expected 'val'");
        Reject(mail.Replace("as val request", "as let request"), "expected 'val'");
        Reject(mail.Replace("on is Probe", "on is Ping"), "duplicate nominal request arm");
        Reject(mail.Replace("respond_with(request.n)", "respond_with(false)"), "NET_NOMINAL_TYPE");
        Reject(mail.Replace("mail.respond_with(request.n)",
            "val stolen = take! request; mail.respond_with(stolen.n)"), "NET_NOMINAL_OWNERSHIP");
        Console.WriteLine("ATTO_NET_TYPED_MAIL_SOURCE_CHECK_PASS positives=2 negatives=5");
        Console.WriteLine("ATTO_NET_TYPED_CHANNEL_SOURCE_CHECK_PASS positives=1 negatives=4");
    }
}

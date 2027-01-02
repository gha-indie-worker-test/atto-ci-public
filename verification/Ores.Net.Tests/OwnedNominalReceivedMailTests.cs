using Ores.Net.Compiler;

/// <summary>
/// A general actor owns the object that it was sent: `take! mail.value` moves it
/// out once, and a later use, a live loan or another loop round refuses that.
/// </summary>
internal static class OwnedNominalReceivedMailTests
{
    private static string Guest(string body, string receive) => $$"""
        define class Parcel as pub let int value = 1; end
        fnc look(Parcel p): int { return p.value; }
        fnc keep(rebind Parcel p): int { return p.value; }
        define actor Sink as
          receive(ActorMail<Parcel> mail): void { return; }
        end
        define actor Worker as
          state { let int seen = 0; }
          {{receive}}(ActorMail<Parcel> mail): void using state.read, state.write { {{body}} return; }
        end
        pub fnc main(): int { return 0; }
        """;

    internal static void Run()
    {
        foreach (string receive in new[] { "receive", "susp receive" })
        {
            void Emit(string body)
            {
                string code = OresStructuredParser.EmitOwnedNominalCSharp(Guest(body, receive));
                if (!code.Contains(".TakeValue<", StringComparison.Ordinal)) throw new Exception("the object stays in the mail: " + body);
            }
            void Reject(string body, string code)
            {
                try { OresStructuredParser.EmitOwnedNominalCSharp(Guest(body, receive)); }
                catch (FormatException e) when (e.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal)) { return; }
                catch (FormatException e) { throw new Exception($"expected {code}, got {e.Message}: {body}"); }
                throw new Exception($"expected {code}: {body}");
            }

            Emit("val k = keep(take! mail.value);");
            Emit("let mut Parcel p = take! mail.value; set p.value <- 4; val k = look(p);");
            Emit("val k = look(mail.value); val n = keep(take! mail.value);");
            Emit("if mail.value.value > 1 do val k = keep(take! mail.value); else val n = keep(take! mail.value); fi");
            Emit("let int i = 0; while i < 3 do set i++; if i > 1 do val k = keep(take! mail.value); break; fi done");

            Emit("self.handle_state(critical-write |s| -> { set s.seen <- keep(take! mail.value); });");

            Reject("val k = keep(take! mail.value); val n = keep(take! mail.value);", "MOVED");
            Reject("val k = keep(take! mail.value); val n = look(mail.value);", "MOVED");
            Reject("if mail.value.value > 1 do val k = keep(take! mail.value); fi val n = mail.value.value;", "MOVED");
            Reject("let int i = 0; while i < 3 do set i++; val k = keep(take! mail.value); done", "MOVED");
            Reject("self.handle_state(critical-write |s| -> { set s.seen <- keep(take! mail.value); }); val n = look(mail.value);", "MOVED");
            Reject("val view = borrow! mail.value; val k = keep(take! mail.value); val n = view.value;", "BORROW");
        }
        string forwarded = OresStructuredParser.EmitOwnedNominalCSharp(Guest("val sink = await spawn Sink(); sink.send(take! mail.value);", "susp receive"));
        if (!forwarded.Contains(".TakeValue<", StringComparison.Ordinal)) throw new Exception("a forwarded object stays in the mail");
    }
}

using Ores.Net.Compiler;

internal static class OwnedNominalSuspendingLoanTests
{
    private const string Helpers = """
        define class Parcel as
          pub val int value;
          pub susp mtd later(self) -> int {
            await process.sleep_async(10);
            return self.value;
          }
        end
        susp fnc read_later(borrow! Parcel p) -> int {
          await process.sleep_async(10);
          return p.value;
        }
        susp fnc plain_later(Parcel p) -> int { return await read_later(p); }
        susp fnc take_later(take! Parcel p) -> int {
          await process.sleep_async(10);
          return p.value;
        }
        susp fnc wait_for(borrow! Parcel p) -> void {
          await process.sleep_async(p.value);
          return;
        }
        fnc both(borrow! Parcel p, int n) -> int { return p.value + n; }
        """;

    private static string Emit(string body) =>
        OresStructuredParser.EmitOwnedNominalCSharp(Helpers +
            "\npub susp fnc main() -> int { val p = new Parcel(21); " + body + " }");

    private static void Reject(string body)
    {
        try { Emit(body); }
        catch (FormatException e) when (e.Message.Contains("NET_NOMINAL_BORROW", StringComparison.Ordinal)) { return; }
        throw new Exception("Expected suspended loan rejection in " + body);
    }

    private static void ActorCall(string call, bool allowed)
    {
        string source = Helpers + "\n" + $$"""
            define actor Reader as
              susp inspect(borrow! Parcel p): int { rt cooperate; return p.value; }
              susp receive(ActorMail<String> mail): void {
                val request = http.claim(mail.value);
                val p = new Parcel(21);
                val n = {{call}};
                await request.respond(200, "text/plain", to_string(n));
                self.end();
                return;
              }
            end
            pub susp fnc main(): void {
              val handler = http.handler("Reader");
              return;
            }
            """;
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException e) when (!allowed && e.Message.Contains("NET_NOMINAL_BORROW", StringComparison.Ordinal))
        {
            return;
        }
        if (!allowed) throw new Exception("Expected actor loan rejection in " + call);
    }

    internal static void Run()
    {
        // The owner stays in the caller's frame until the directly awaited operation retires.
        Emit("val x = await read_later(p); val q = take! p; return x + q.value;");
        Emit("val x = await (plain_later(borrow! p)); return x + p.value;");
        Emit("val x = await p.later(); return x + p.value;");
        Emit("val x = await (true ? read_later(p) : plain_later(p)); return x + p.value;");
        Emit("val pending = read_later(new Parcel(21)); return p.value + await pending;");
        Emit("await wait_for(p); return p.value + p.value;");
        // Without `await` the call waits too, unless a local keeps it.
        Emit("read_later(p); wait_for(p); val q = take! p; return q.value;");
        Emit("val ended = trap! read_later(p); val q = take! p; return q.value;");
        Emit("val int x = read_later(p); val q = take! p; return x + q.value;");
        Emit("val x = read_later(p) + 1; val q = take! p; return x + q.value;");
        Emit("val x = (read_later(p)) + 1; val q = take! p; return x + q.value;");
        Emit("val pending = take_later(take! p); val x = await pending; return x + x;");

        Reject("val Future<int> pending = read_later(p); val q = take! p; return q.value + await pending;");
        Reject("val pending = plain_later(borrow! p); return await pending;");
        Reject("val pending = p.later(); return await pending;");
        Reject("val pending = true ? read_later(p) : plain_later(p); return await pending;");
        Reject("val view = borrow! p; await process.sleep_async(10); return view.value;");
        Reject("return both(p, await read_later(p));");
        Reject("return both(p, read_later(new Parcel(21)));");
        Reject("val pending = plain_later(p); return await pending;");
        Reject("val pending = (read_later(p)); return await pending;");

        // Root last-use is limited to proven independent awaits. A dormant
        // lexical name cannot be used or resurrected via a control-flow join.
        Emit("val view = borrow! p; val n = view.value; await process.sleep_async(10); val q = take! p; return n + q.value;");
        Emit("val pending = task<int> { return 21; }; val view = borrow! p; val n = view.value; val value = await pending; return n + value;");
        Emit("val view = borrow! p; val n = view.value; if (n eq 21) { await process.sleep_async(10); } else { return view.value + view.value; } val q = take! p; return n + q.value;");
        Emit("val view = borrow! p; val other = borrow! view; val n = other.value; await process.sleep_async(10); val q = take! p; return n + q.value;");
        Reject("val view = borrow! p; if (p.value eq 21) { await process.sleep_async(10); } return view.value;");
        // The first branch's expiration does not release the second branch's
        // loan: before its own await, the owner is still borrowed.
        Reject("val view = borrow! p; if (p.value eq 21) { await process.sleep_async(10); } else { val q = take! p; return q.value; } return 42;");
        Reject("val view = borrow! p; loop { if (p.value eq 21) { await process.sleep_async(10); break; } } return view.value;");
        Reject("val view = borrow! p; try { await process.sleep_async(10); return 42; } catch (e) { return view.value; }");
        Reject("val values = Array.of(21); for (const item of values) { await process.sleep_async(10); } return 42;");
        Reject("val view = borrow! mut p; await process.sleep_async(10); return 42;");
        Reject("val view = borrow! p; val n = await read_later(p); return n + n;");

        // An HTTP actor can stop observing its task on cancellation before the task retires.
        ActorCall("await take_later(take! p)", allowed: true);
        ActorCall("await read_later(p)", allowed: false);
        ActorCall("self.inspect(p)", allowed: false);
    }
}

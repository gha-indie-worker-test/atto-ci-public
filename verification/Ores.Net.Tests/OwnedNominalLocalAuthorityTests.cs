using Ores.Net.Compiler;

internal static class OwnedNominalLocalAuthorityTests
{
    private const string Definitions = """
        define class Boxed as
          pub let int value = 1;
          pub update(mut self)(): void { set self.value <- 42; }
          pub inspect(): int { return self.value; }
        end
        fnc write(borrow! mut Boxed target): void { set target.value <- 42; }
        define class Holder as pub let mut Boxed item; end
        fnc forward(mut Boxed target): void { write(target); }
        fnc make(): Boxed { return new Boxed(); }
        fnc holder(): Holder { return new Holder(new Boxed()); }
        fnc read(Boxed item): int { return item.value; }
        fnc process(borrow! Boxed item): int { return read(item); }
        define class Marker as pub final int id = 7; end
        define class Snapshot as
          pub val Shared<Marker> witness;
          pub val Boxed item;
          pub inspect(): int { return self.item.value; }
        end
        fnc snapshot(): Snapshot { return new Snapshot(share! new Marker(), new Boxed()); }
        fnc inspect_snapshot(Snapshot owner): int { return owner.item.value; }
        """;

    private static void Emit(string body) => OresStructuredParser.EmitOwnedNominalCSharp(
        Definitions + "\npub fnc main(): int { " + body + " }");

    private static void Reject(string body, string code)
    {
        try { Emit(body); }
        catch (FormatException e) when (e.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal))
        {
            return;
        }
        throw new Exception("Expected local authority rejection in " + body);
    }

    internal static void Run()
    {
        foreach (string qualifier in new[] { "const", "let" })
        {
            string declaration = qualifier + " Boxed x = new Boxed(); ";
            Reject(declaration + "set x.value <- 42; return x.value;", "MUTABILITY");
            Reject(declaration + "x.update(); return x.value;", "BORROW");
            Reject(declaration + "write(borrow! x); return x.value;", "BORROW");
            Reject(declaration + "val alias = borrow! mut x; return alias.value;", "BORROW");
            Emit(declaration + "return x.value;");
        }
        foreach (string qualifier in new[] { "val", "val mut", "const mut", "let mut" })
        {
            string declaration = qualifier + " Boxed x = new Boxed(); ";
            Emit(declaration + "set x.value <- 42; x.update(); write(borrow! x); return x.value;");
            Reject(declaration + "val view = borrow! x; set x.value <- 42; return view.value;", "BORROW");
            Reject(declaration + "val view = borrow! x; write(borrow! view); return view.value;", "BORROW");
        }
        Emit("let x = new Boxed(); set x <- new Boxed(); return x.value;");
        Reject("let x = new Boxed(); set x <- new Boxed(); set x.value <- 42; return 42;", "MUTABILITY");
        Reject("val x = new Boxed(); set x <- new Boxed(); return x.value;", "OWNERSHIP");
        Emit("const mut int x = 42; return x;");
        RejectMissingMutableArgument("val x = new Boxed(); write(x); return x.value;");
        RejectMissingMutableArgument("val x = new Holder(new Boxed()); write(x.item); return x.item.value;");
        RejectMissingMutableArgument("write(new Boxed()); return 42;");
        RejectMissingMutableArgument("val x = new Boxed(); write(take! x); return 42;");
        Emit("val x = new Holder(new Boxed()); write(borrow! x.item); return x.item.value;");
        Emit("val x = new Boxed(); forward(borrow! x); return x.value;");
        Emit("val x = new Boxed(); val writer = borrow! mut x; write(writer); return writer.value;");
        Reject("val x = new Boxed(); val reader = borrow! x; write(reader); return reader.value;", "BORROW");
        // Complete managed storage and independently owned results give a
        // synchronous temporary loan an actual checked call owner.
        Emit("return read(make());");
        Emit("return read(new Boxed());");
        Emit("return make().inspect();");
        Emit("return snapshot().inspect();");
        Emit("return inspect_snapshot(snapshot());");
        Emit("val x = new Boxed(); return process(borrow! x);");
        RejectAmbiguousTemporary("return read(holder().item);");
        RejectAmbiguousTemporary("return holder().item.inspect();");
        RejectAmbiguousTemporary("return read(snapshot().item);");
        RejectAmbiguousTemporary("return read(borrow! holder().item);");
        Reject("val x = new Boxed(); return read(take! x);", "BORROW");
        NamedArgumentLoans();
        NamedMemberArguments();
        ExplicitWorkersSelection();
    }

    private static void NamedArgumentLoans()
    {
        const string helpers = """
            fnc inspect(Boxed first, Boxed second): int { return first.value + second.value; }
            fnc consume(Boxed first, take! Boxed second): int { return first.value + second.value; }
            fnc update(Boxed first, mut Boxed second): int { set second.value <- 42; return first.value; }
            fnc step(mut Boxed counter, int digit): int {
                set counter.value <- counter.value * 10 + digit;
                return counter.value;
            }
            fnc combine(int first, int second): int { return first * 2 + second; }
            """;
        string Compile(string body) => OresStructuredParser.EmitOwnedNominalCSharp(Definitions + helpers +
            "\npub fnc main(): int { " + body + " }");
        void Deny(string body, string diagnostic)
        {
            try { Compile(body); }
            catch (FormatException e) when (e.Message.Contains("NET_NOMINAL_" + diagnostic + ":", StringComparison.Ordinal)) { return; }
            throw new Exception("Expected named argument rejection for " + body);
        }

        string readers = Compile("val x = new Boxed(); return inspect(second: x, first = borrow! x);");
        if (!readers.Contains("Local_second_1: Local_x_0, Local_first_0: Local_x_0", StringComparison.Ordinal))
            throw new Exception("named arguments did not retain source evaluation order and checked slots");
        Compile("val x = new Boxed(); return inspect(x, second: x);");
        string effectful = Compile("val c = new Boxed(); return combine(second: step(borrow! c, 2), first = step(borrow! c, 3));");
        int second = effectful.IndexOf("Local_second_1: NominalProgram.Call_", StringComparison.Ordinal);
        int first = effectful.IndexOf("Local_first_0: NominalProgram.Call_", StringComparison.Ordinal);
        if (second < 0 || first <= second)
            throw new Exception("named nested operations lost labeled source operands");

        Deny("val x = new Boxed(); return inspect(second: take! x, first: x);", "BORROW");
        Deny("val x = new Boxed(); return consume(second: take! x, first: x);", "MOVED");
        Deny("val x = new Boxed(); return consume(first: x, second = take! x);", "BORROW");
        Deny("val x = new Boxed(); return update(first: x, second: borrow! x);", "BORROW");
        Deny("val x = new Boxed(); return update(second: borrow! x, first = x);", "BORROW");
        Deny("val x = new Boxed(); return inspect(x, first: x);", "CALL");
        Deny("val x = new Boxed(); return inspect(first: x, first = x);", "CALL");
        Deny("val x = new Boxed(); return inspect(second: x, x);", "CALL");
        Deny("val x = new Boxed(); return inspect(unknown: x, first: x);", "CALL");
    }

    private static void NamedMemberArguments()
    {
        const string declarations = """
            define class ImplicitDuo as pub val int left; pub val int right; end
            define class ExplicitDuo as
                pub val int left;
                pub val int right;
                pub constructor(int first, int second) { self.left = first; self.right = second; }
            end
            define interface Combiner as
                combine(int left, int right): int;
            end
            define class ConcreteCombiner implements Combiner as
                pub combine(int first, int second): int { return first*10 + second; }
            end
            fnc via_interface(Combiner c): int { return c.combine(right=2, left:4); }
            define class PairOwners as pub val Boxed left; pub val Boxed right; end
            define class OtherOwner as
                pub val int number;
                pub inspect(take! OtherOwner other): int { return self.number + other.number; }
            end
            """;
        string Compile(string body) => OresStructuredParser.EmitOwnedNominalCSharp(Definitions + declarations +
            "\npub fnc main(): int { " + body + " }");
        void Deny(string body, string diagnostic)
        {
            try { Compile(body); }
            catch (FormatException e) when (e.Message.Contains("NET_NOMINAL_" + diagnostic + ":", StringComparison.Ordinal)) { return; }
            throw new Exception("Expected named member argument rejection for " + body);
        }

        string implicitConstructor = Compile("val d = new ImplicitDuo(right:2, left=4); return d.left*10+d.right;");
        if (!implicitConstructor.Contains("Local_right: 2L, Local_left: 4L", StringComparison.Ordinal))
            throw new Exception("implicit fields did not supply constructor labels");
        string explicitConstructor = Compile("val d = new ExplicitDuo(second:2, first=4); return d.left*10+d.right;");
        if (!explicitConstructor.Contains("Local_second_1: 2L, Local_first_0: 4L", StringComparison.Ordinal))
            throw new Exception("explicit constructor labels lost their checked parameter slots");
        string direct = Compile("val x = new ConcreteCombiner(); return x.combine(second:2,first=4);");
        if (!direct.Contains("Call_combine(Local_second_1: 2L, Local_first_0: 4L)", StringComparison.Ordinal))
            throw new Exception("concrete method labels do not match its declaration");
        string contract = Compile("val x = new ConcreteCombiner(); return via_interface(x);");
        if (!contract.Contains("Call_combine(Local_right: 2L, Local_left: 4L)", StringComparison.Ordinal))
            throw new Exception("interface call must bind the statically selected contract names");
        Compile("val a = new Boxed(); val b = new Boxed(); val d = new PairOwners(right: take! b,left:take! a); return d.left.value;");
        Deny("val x = new Boxed(); val d = new PairOwners(right:take! x,left:take! x); return d.left.value;", "MOVED");
        Deny("val x = new OtherOwner(21); return x.inspect(other: take! x);", "BORROW");
        Deny("val d = new ImplicitDuo(left:4,left=2); return d.left;", "CALL");
        Deny("val x = new ConcreteCombiner(); return x.combine(right:2,left=4);", "CALL");
    }

    private static void RejectAmbiguousTemporary(string body)
    {
        try { Emit(body); }
        catch (FormatException e) when (e.Message.Contains("E_BORROW_AMBIGUOUS", StringComparison.Ordinal)) { return; }
        throw new Exception("Expected a proven temporary loan place for " + body);
    }

    private static void RejectMissingMutableArgument(string body)
    {
        try { Emit(body); }
        catch (FormatException e) when (e.Message.Contains("E_BORROW_MUT_REQUIRED", StringComparison.Ordinal)) { return; }
        throw new Exception("Expected explicit writable argument loan for " + body);
    }

    private static void ExplicitWorkersSelection()
    {
        const string actor = """
            define class Ping implements UnaryRequest<int> as
              pub val int n;
            end
            define serial actor Reader receives Ping sends int as
              receive(ActorMail<Ping> mail): void {
                mail.respond_with(mail.value.n).unwrap();
              }
            end
            """;
        string Source(string selection, string prefix = "") =>
            actor + "\npub susp fnc main(): int { " + prefix +
            " val reader = await spawn Reader()" + selection +
            "; val result = await reader.request(new Ping(42)); stop! reader; await reader.get_done(); return result.unwrap(); }";
        void RejectSelection(string selection, string diagnostic, string prefix = "")
        {
            try { OresStructuredParser.EmitOwnedNominalCSharp(Source(selection, prefix)); }
            catch (FormatException e) when (e.Message.Contains(diagnostic, StringComparison.Ordinal)) { return; }
            throw new Exception("Expected explicit worker rejection for " + selection);
        }

        const string flag = "ATTO_REQUIRE_EXPLICIT_SUPERVISOR";
        const string quota = "ATTO_WORKERS_MAX_CHILDREN";
        string? oldFlag = Environment.GetEnvironmentVariable(flag);
        string? oldQuota = Environment.GetEnvironmentVariable(quota);
        try
        {
            Environment.SetEnvironmentVariable(flag, "1");
            Environment.SetEnvironmentVariable(quota, "1");
            string direct = OresStructuredParser.EmitOwnedNominalCSharp(Source(" under workers"));
            string with = OresStructuredParser.EmitOwnedNominalCSharp(Source(
                " with { supervisor = workers; resources { mailbox_capacity = 1; } }"));
            if (!direct.Contains("supervised: true", StringComparison.Ordinal) ||
                !with.Contains("supervised: true, mailboxCapacity: 1", StringComparison.Ordinal))
                throw new Exception("compiled spawn lacks typed workers and mailbox selection");
            RejectSelection("", "E_SUPERVISOR_REQUIRED");
            RejectSelection(" under other", "E_SUPERVISOR_SELECTION");
            RejectSelection(" under workers", "E_SUPERVISOR_SELECTION", "val workers = 1;");
            RejectSelection(" under workers with { supervisor = workers; }", "E_SUPERVISOR_SELECTION");
            RejectSelection(" with { supervisor = workers; resources { mailbox_capacity = 0; } }", "E_SPAWN_POLICY");
            Environment.SetEnvironmentVariable(flag, "0");
            OresStructuredParser.EmitOwnedNominalCSharp(Source(""));
            Environment.SetEnvironmentVariable(quota, "01");
            try { OresStructuredParser.EmitOwnedNominalCSharp(Source(" under workers")); }
            catch (FormatException e) when (e.Message.Contains("E_SPAWN_POLICY", StringComparison.Ordinal)) { return; }
            throw new Exception("Expected malformed worker quota rejection");
        }
        finally
        {
            Environment.SetEnvironmentVariable(flag, oldFlag);
            Environment.SetEnvironmentVariable(quota, oldQuota);
        }
    }
}

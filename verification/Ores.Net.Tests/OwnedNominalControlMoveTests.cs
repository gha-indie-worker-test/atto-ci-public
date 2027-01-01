using Ores.Net.Compiler;

internal static class OwnedNominalControlMoveTests
{
    private const string Parcel = "define class Parcel as pub val int value; end\n";

    private static string Emit(string body) => OresStructuredParser.EmitOwnedNominalCSharp(
        Parcel + "pub fnc main() -> int { " + body + " }");

    private static void Reject(string body, string code = "MOVED")
    {
        try { Emit(body); }
        catch (FormatException e) when (e.Message.Contains("NET_NOMINAL_" + code + ":", StringComparison.Ordinal))
        {
            return;
        }
        throw new Exception("Expected owner move rejection in " + body);
    }

    internal static void Run()
    {
        // A break or throw inside a conditional must not reanimate a moved owner.
        Reject("val p = new Parcel(21); loop { if p.value eq 21 do val q = take! p; break; fi } return p.value + p.value;");
        Reject("val p = new Parcel(21); try { if p.value eq 21 do val q = take! p; throw! new Error(\"fail\"); fi } catch (e) { return p.value + p.value; } return 0;");
        Reject("val p = new Parcel(21); while true do if p.value eq 21 do val q = take! p; break; fi done return p.value;");
        Reject("val p = new Parcel(21); for (let int i = 0; i < 2; set i++) { if p.value eq 21 do val q = take! p; break; fi } return p.value;");
        Reject("val p = new Parcel(21); loop { if p.value eq 21 do val q = take! p; continue; fi break; } return 42;", "OWNERSHIP");
        Reject("let p = new Parcel(21); try { val q = take! p; set p <- new Parcel(21); } catch (e) { return p.value; } return 42;");
        Reject("val p = new Parcel(21); loop { loop { if p.value eq 21 do val q = take! p; break; fi } break; } return p.value;");

        // Iteration-local consumption and the repaired backedge retain the outer owner.
        Emit("val p = new Parcel(21); loop { val local = new Parcel(p.value); val q = take! local; if q.value eq 21 do break; fi } return p.value + p.value;");
        Emit("val p = new Parcel(21); try { val local = new Parcel(p.value); val q = take! local; if q.value eq 21 do throw! new Error(\"fail\"); fi } catch (e) { return p.value + p.value; } return 0;");
        Emit("let p = new Parcel(21); let int i = 0; while i < 2 do val q = take! p; set p <- new Parcel(q.value); set i++; continue; done return p.value + p.value;");
        Emit("val p = new Parcel(21); loop { val q = take! p; break; } return 42;");
        Emit("val p = new Parcel(21); try { val q = take! p; return q.value + q.value; } catch (e) { return 42; }");
    }
}

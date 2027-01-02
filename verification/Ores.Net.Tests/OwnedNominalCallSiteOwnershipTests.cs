using Ores.Net.Compiler;

/// <summary>
/// `mut` and `rebind` parameters: the call says `borrow!` or `take!`, and the
/// body decides whether a loan is enough. Follows atto-spec
/// decisions/2026-12-31-ownership-operators-call-site-only.md.
/// </summary>
internal static class OwnedNominalCallSiteOwnershipTests
{
    private const string Items = """
        define class Item as pub let int x; end
        define class Box as
          val Item item;
          pub constructor(rebind Item item) { self.item = take! item; }
          pub get(): int { return self.item.x; }
        end
        fnc wrap(rebind Item item): Box { return new Box(take! item); }
        fnc wrap_next(mut Item item): Box { set item.x <- item.x + 1; return new Box(take! item); }
        fnc look(rebind Item item): int { return item.x; }
        fnc bump(mut Item item): void { set item.x <- item.x + 1; return; }
        fnc both(rebind mut Item item): int { set item.x <- item.x + 5; return item.x; }
        fnc give(rebind Item item): Item { return take! item; }
        fnc pass(mut Item item): Box { return wrap(take! item); }
        fnc maybe(rebind Item item, bool keep): int {
          if keep do val Box b = new Box(take! item); return b.get(); fi
          return item.x + 1;
        }
        fnc plain(Item item): int { return item.x; }

        """;

    private static string Emit(string source) => OresStructuredParser.EmitOwnedNominalCSharp(source);

    private static string Guest(string body) =>
        Items + "pub fnc main(): int { val mut a = new Item(41); " + body + " }";

    private static void Reject(string source, string code, string text = "")
    {
        try { Emit(source); }
        catch (FormatException e) when (e.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal) &&
            e.Message.Contains(text, StringComparison.Ordinal))
        {
            return;
        }
        catch (FormatException e)
        {
            throw new Exception($"Expected {code} {text}, got {e.Message}\n{source}");
        }
        throw new Exception($"Expected {code} rejection\n{source}");
    }

    internal static void Run()
    {
        KeepingNeedsATransfer();
        BorrowingAcceptsBoth();
        MarkersGrantNothingElse();
        EachParameterAlone();
        Interfaces();
        Suspension();
        Modules();
        Generics();
        SameAsTheOldSpelling();
        ReturnedOwners();
        TakenValues();
    }

    private static void KeepingNeedsATransfer()
    {
        foreach (string call in new[] { "wrap({0})", "wrap_next({0})", "give({0})", "pass({0})", "maybe({0}, false)" })
        {
            Emit(Guest($"val kept = {string.Format(call, "take! a")}; return 0;"));
            Emit(Guest($"val kept = {string.Format(call, "new Item(3)")}; return a.x;"));
            foreach (string argument in new[] { "a", "borrow! a" })
                Reject(Guest($"val kept = {string.Format(call, argument)}; return 0;"), "OWNERSHIP", "the body keeps parameter item");
            Reject(Guest($"val kept = {string.Format(call, "take! a")}; return a.x;"), "MOVED");
        }
    }

    private static void BorrowingAcceptsBoth()
    {
        Emit(Guest("return look(a) + look(borrow! a) + a.x;"));
        Emit(Guest("bump(borrow! a); return a.x;"));
        Emit(Guest("val n = both(borrow! a); return n + a.x + both(new Item(1));"));
        foreach (string call in new[] { "look", "bump", "both" })
        {
            Emit(Guest($"{call}(take! a); return 7;"));
            // The transfer ends the caller's use, although the body only borrows.
            Reject(Guest($"{call}(take! a); return a.x;"), "MOVED");
        }
        Reject(Guest("bump(a); return a.x;"), "BORROW", "E_BORROW_MUT_REQUIRED");
    }

    private static void MarkersGrantNothingElse()
    {
        Reject(Guest("return plain(take! a);"), "BORROW", "declare it mut or rebind");
        // `rebind` alone gives no right to write, however the value arrives.
        foreach (string argument in new[] { "a", "borrow! a", "take! a" })
            Reject($$"""
                define class Item as pub let int x; end
                fnc write(rebind Item item): void { set item.x <- 1; return; }
                pub fnc main(): int { val mut a = new Item(41); write({{argument}}); return 0; }
                """, "OWNERSHIP");
        Reject("""
            define class Item as pub let int x; end
            fnc give(rebind Item item): Item { return take! item; }
            fnc leak(Item item): Item { return give(take! item); }
            pub fnc main(): int { return 0; }
            """, "OWNERSHIP");
        Reject(Guest("const view = borrow! a; bump(take! a); return view.x;"), "BORROW");
        foreach (string written in new[] { "rebind take! Item item", "rebind borrow! Item item" })
            Reject($$"""
                define class Item as pub let int x; end
                fnc f({{written}}): int { return item.x; }
                pub fnc main(): int { return 0; }
                """, "SIGNATURE");
        const string count = "fnc count(rebind int n): int { set n <- n + 1; return n; } pub fnc main(): int { return count(4); }";
        Emit(count);
        Reject(count.Replace("rebind int", "int"), "OWNERSHIP");
        // `rebind` stays usable as a name.
        Emit("fnc same(int rebind): int { return rebind; } pub fnc main(): int { return same(6); }");
    }

    private static void EachParameterAlone()
    {
        static string Merge(string arguments, string after = "") => Items + $$"""
            fnc merge(mut Item kept, mut Item used, rebind Item seen): Box {
              set used.x <- used.x + seen.x;
              set kept.x <- kept.x + used.x;
              return new Box(take! kept);
            }
            pub fnc main(): int {
              val mut a = new Item(1); val mut b = new Item(10); val mut c = new Item(100);
              val made = merge({{arguments}});
              return made.get(){{after}};
            }
            """;
        Emit(Merge("take! a, borrow! b, c", " + b.x + c.x"));
        Emit(Merge("take! a, take! b, take! c"));
        Emit(Merge("used: borrow! b, seen: c, kept: take! a", " + b.x"));
        Reject(Merge("borrow! a, borrow! b, c"), "OWNERSHIP", "keeps parameter kept");
        Reject(Merge("take! a, take! b, c", " + b.x"), "MOVED");
        Reject(Merge("take! a, borrow! b, b"), "BORROW");
    }

    private static void Interfaces()
    {
        static string Sink(string declared, string body, string argument) => Items + $$"""
            define interface Sink as accept({{declared}} item): int; end
            define class Taker implements Sink as
              pub accept({{declared}} item): int { {{body}} }
            end
            fnc send(Sink sink, mut Item item): int { return sink.accept({{argument}}); }
            pub fnc main(): int { val sink = new Taker(); return send(sink, new Item(7)); }
            """;
        const string keeps = "val Box b = new Box(take! item); return b.get();";
        const string reads = "return item.x + 1;";
        // Nothing shows whether an implementation keeps a `rebind` parameter.
        Emit(Sink("rebind Item", keeps, "take! item"));
        Emit(Sink("rebind Item", reads, "take! item"));
        Reject(Sink("rebind Item", reads, "item"), "OWNERSHIP", "through an interface, rebind parameter item always receives the value");
        // `mut` can be lent, so no implementation may keep it.
        Emit(Sink("mut Item", reads, "borrow! item"));
        Emit(Sink("mut Item", reads, "take! item"));
        Reject(Sink("mut Item", keeps, "take! item"), "TYPE", "keeps parameter item, but the interface lets a caller lend it");
        // Bodies are read once before the check that every class has every method.
        Reject("""
            define class Item as pub let int x; end
            define interface Sink as accept(mut Item item): int; end
            define class Empty implements Sink as pub let int n; end
            fnc send(mut Sink sink, mut Item item): int { return sink.accept(take! item); }
            pub fnc main(): int { return 0; }
            """, "TYPE", "accept");
    }

    private static void Suspension()
    {
        static string Later(string parameter, string argument) => $$"""
            define class Item as pub let int x; end
            susp fnc later({{parameter}} item): int { await process.sleep_async(1); return item.x; }
            pub susp fnc main(): int { val mut a = new Item(41); val n = await later({{argument}}); return n; }
            """;
        foreach (string parameter in new[] { "rebind Item", "mut Item", "rebind mut Item" })
            Emit(Later(parameter, "take! a"));
        foreach (string parameter in new[] { "mut Item", "rebind mut Item" })
            Reject(Later(parameter, "borrow! a"), "OWNERSHIP", "a loan to mut parameter item cannot cross a suspension");
        Emit(Later("rebind Item", "a"));
    }

    // A module inside a file is read as a source of its own.
    private static void Modules()
    {
        static string Shelf(string argument) => $$"""
            define module shelf as
              pub define class Item as pub let int x; end
              pub define class Box as
                val Item item;
                pub constructor(rebind Item item) { self.item = take! item; }
                pub get(): int { return self.item.x; }
              end
              pub fnc wrap(rebind Item item): Box { return new Box(take! item); }
            end
            pub fnc main(): int {
              val item = new shelf.Item(42);
              val box = shelf.wrap({{argument}}); return box.get();
            }
            """;
        Emit(Shelf("take! item"));
        Reject(Shelf("item"), "OWNERSHIP", "keeps parameter item");
    }

    // Every set of type arguments gets its own answer.
    private static void Generics()
    {
        static string Or(string type, string made, string other) => Items + $$"""
            fnc or<T>(rebind Option<T> made, rebind T other): T {
              match made over
                on Some(value) -> { return take! value; }
                on None -> { return take! other; }
              end
            }
            fnc hand<T>(rebind Option<T> made, rebind T other): T { return or<T>(take! made, take! other); }
            pub fnc main(): int {
              val Option<Item> some = Some(new Item(4)); val spare = new Item(5); val Option<int> number = Some(6);
              val {{type}} kept = hand<{{type}}>({{made}}, {{other}});
              return 7;
            }
            """;
        Emit(Or("Item", "take! some", "take! spare"));
        Emit(Or("Item", "Some(new Item(1))", "new Item(2)"));
        Emit(Or("Item", "None", "take! spare"));
        Emit(Or("int", "take! number", "3"));
        Reject(Or("Item", "some", "take! spare"), "OWNERSHIP", "keeps parameter made");
        Reject(Or("Item", "take! some", "spare"), "OWNERSHIP", "keeps parameter other");

        static string Cell(string argument, string after) => Items + $$"""
            define class Cell<T> as
              pub let Option<T> held;
              pub constructor(rebind Option<T> held) { self.held = take! held; }
              pub look(rebind T next): int { return 1; }
            end
            pub mtd (mut self: Cell<T>) put(rebind T next) -> void { set self.held <- Some(take! next); return; }
            pub fnc main(): int {
              val mut cell = new Cell<Item>(None); val item = new Item(4);
              cell.{{argument}}; return {{after}};
            }
            """;
        Emit(Cell("put(take! item)", "1"));
        Emit(Cell("look(item)", "item.x"));
        Reject(Cell("put(item)", "1"), "OWNERSHIP", "keeps parameter next");
        Reject(Cell("put(take! item)", "item.x"), "MOVED");
    }

    // `return p` is `return take! p`, also as the payload of Some, Ok or Err and as
    // an arm of a conditional or a match: both spellings give the same code.
    private static void ReturnedOwners()
    {
        static string Give(string type, string value) => $$"""
            define class Item as pub let int x; end
            fnc give(bool first, rebind Item a, rebind Item b): {{type}} { return {{value}}; }
            pub fnc main(): int { return 0; }
            """;
        foreach ((string type, string value) in new[]
        {
            ("Item", "{0}"), ("Item", "({0})"), ("Option<Item>", "Some({0})"), ("Result<Item, String>", "Ok({0})"),
            ("Result<int, Item>", "Err({0})"), ("Result<Option<Item>, String>", "Ok(Some({0}))"),
            ("Item", "first ? {0} : {1}"), ("Option<Item>", "first ? Some({0}) : None"), ("Option<Item>", "Some(first ? {0} : {1})"),
            ("Item", "if first then {0} else {1} fi"), ("Item", "if first then {0} elif a.x eq 2 then {1} else new Item(3) fi"),
            ("Item", "match first over on true -> {0} on false -> {1} end"),
            ("Option<Item>", "match first over on true -> Some({0}) on false -> None end"),
        })
        {
            string plain = Emit(Give(type, string.Format(value, "a", "b")));
            if (plain != Emit(Give(type, string.Format(value, "take! a", "take! b"))))
                throw new Exception("return with and without take! gave different code: " + value);
        }
        foreach (string value in new[] { "Some(a).is_some() ? None : None", "(Some(a)).is_some() ? None : None" })
            Reject(Give("Option<Item>", value), "OWNERSHIP");
        Reject(Give("Option<Item>", "Some(a)").Replace("rebind Item a", "Item a"), "OWNERSHIP", "consuming position");
    }

    // `take!` of a value that can be copied ends the use of the name and nothing else.
    private static void TakenValues()
    {
        static string Body(string type, string value, string statements) => $$"""
            define enum Level { Low, High { by: int } }
            fnc keep({{type}} v): int { return 1; }
            pub fnc main(): int { let {{type}} a = {{value}}; {{statements}} return 0; }
            """;
        foreach ((string type, string value) in new[]
            { ("int", "1"), ("bool", "true"), ("String", "\"x\""), ("Level", "Level.Low"), ("Level", "Level.High { by: 1 }") })
        {
            Emit(Body(type, value, "val b = a; val c = take! a; keep(b); keep(c);"));
            Emit(Body(type, value, $"keep(take! a); set a <- {value}; keep(a);"));
            foreach (string use in new[]
            {
                "val b = take! a; keep(a);", "keep(take! a); keep(take! a);", "if true do keep(take! a); fi keep(a);",
            })
                Reject(Body(type, value, use), "MOVED");
            string loop = "let int i = 0; while i < 2 do keep(take! a);{0} set i++; done";
            Reject(Body(type, value, string.Format(loop, "")), "MOVED", "repeating loop");
            Emit(Body(type, value, string.Format(loop, $" set a <- {value};")));
        }
    }

    // The parameter's spelling changes what the checker allows, not the code.
    private static void SameAsTheOldSpelling()
    {
        static string Give(string parameter) => $$"""
            define class Item as pub let int x; end
            fnc give({{parameter}} item): Item { return take! item; }
            fnc read({{parameter}} item): int { return item.x; }
            pub fnc main(): int { val a = new Item(5); val b = give(take! a); return read(take! b); }
            """;
        string old = Emit(Give("take! Item"));
        foreach (string parameter in new[] { "rebind Item", "mut Item", "rebind mut Item" })
            if (Emit(Give(parameter)) != old) throw new Exception("Parameter spelling changed the emitted code: " + parameter);
    }
}

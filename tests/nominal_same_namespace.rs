//! Files of one namespace see each other's top-level declarations, except
//! those marked `internal` (atto-spec 2026-12-31-same-namespace-access).
#[path = "support/nominal_guest.rs"]
mod nominal_guest;
use nominal_guest::{compile_package, run_package};

const IMPORT: &str = "import namespace s from \"./s.atto\";";

fn program(import: &str, main: &str) -> String {
    format!("{import}\npub fnc main(): int {{ {main} }}")
}

/// Compiles a program that must be refused and returns the message.
fn refused(source: &str, files: &[(&str, &str)]) -> String {
    compile_package(source, files).expect_err(source)
}

#[test]
fn unmarked_declarations_are_shared() {
    let shared = "
        fnc twice(int n): int { return n * 2; }
        fnc same<T>(T value): T { return value; }
        define class Square as
          val int side;
          pub area(): int { return self.side * self.side; }
          static fnc corners(): int { return 4; }
          pub static fnc edges(): int { return s_edges(); }
        end
        fnc s_edges(): int { return 4; }
        define interface Shape as area(): int; end
        define enum Color as Red, Blue end
        define class Box<T> as pub val T item; end";
    for (main, expected) in [
        ("return s.twice(21);", 42),
        ("return s.same<int>(7);", 7),
        ("val s.Square q = new s.Square(6); return q.area();", 36),
        ("return s.Square.edges();", 4),
        ("val s.Box<int> b = new s.Box<int>(5); return b.item;", 5),
        (
            "val s.Color c = s.Color.Blue; if c == s.Color.Blue do return 3; fi return 1;",
            3,
        ),
    ] {
        let source = program(IMPORT, main);
        assert_eq!(
            run_package(&source, &[("s.atto", shared)]),
            Some(expected),
            "{main}"
        );
    }
    let shape = "import namespace s from \"./s.atto\";
        define class Dot implements s.Shape as pub area(): int { return 9; } end
        pub fnc main(): int { val s.Shape d = new Dot(); return d.area(); }";
    assert_eq!(run_package(shape, &[("s.atto", shared)]), Some(9));
    // A class member without `pub` stays private.
    let source = program(IMPORT, "return s.Square.corners();");
    assert!(refused(&source, &[("s.atto", shared)]).contains("private static method"));
}

#[test]
fn a_named_namespace_spans_folders() {
    let helper = "use namespace shapes; fnc twice(int n): int { return n * 2; }";
    let source = "use namespace shapes;
        import namespace shapes as s from \"./deep/s.atto\";
        pub fnc main(): int { return s.twice(4); }";
    let error = refused(source, &[("deep/s.atto", helper)]);
    // Importing one of two files of a namespace by its name is still refused.
    assert!(error.contains("E_NAMESPACE_PARTIAL"), "{error}");
}

#[test]
fn other_namespaces_and_internal_names_are_not_shared() {
    let plain = "fnc twice(int n): int { return n * 2; }";
    let call = "return s.twice(21);";
    let from = |path: &str| program(&format!("import namespace s from \"{path}\";"), call);
    let own_scope = format!("use file namespace;\n{plain}");
    let internal = "internal fnc twice(int n): int { return n * 2; }";
    for (source, file, text) in [
        // A child folder is a namespace of its own.
        (from("./child/s.atto"), "child/s.atto", plain),
        (from("./s.atto"), "s.atto", own_scope.as_str()),
        (
            format!("use file namespace;\n{}", from("./s.atto")),
            "s.atto",
            plain,
        ),
        (from("./s.atto"), "s.atto", internal),
    ] {
        let error = refused(&source, &[(file, text)]);
        assert!(
            error.contains("private imported function"),
            "{file} {text}: {error}"
        );
    }
    for declaration in [
        "internal define class Hidden as pub val int n; end",
        "internal define interface Hidden as n(): int; end",
        "internal define enum Hidden as One, Two end",
        "internal class Hidden as pub val int n; end",
        "internal define class Hidden<T> as pub val T n; end",
    ] {
        let name = if declaration.contains("<T>") {
            "s.Hidden<int>"
        } else {
            "s.Hidden"
        };
        let source = format!(
            "{IMPORT}\nfnc f({name} h): int {{ return 1; }}\npub fnc main(): int {{ return 1; }}"
        );
        let error = refused(&source, &[("s.atto", declaration)]);
        assert!(error.contains("private"), "{declaration}: {error}");
    }
}

#[test]
fn internal_works_in_its_own_file() {
    let shared = "internal fnc secret(): int { return 40; }
        internal define class Pair as pub val int n; end
        pub fnc answer(): int { val p = new Pair(1); return secret() + p.n; }";
    // The other file has an `internal` function of the same name.
    let own = "internal define module m as pub fnc one(): int { return 1; } end
        internal fnc secret(): int { return 0; }";
    let source = format!(
        "{IMPORT}\n{own}\npub fnc main(): int {{ return s.answer() + secret() + m.one(); }}"
    );
    assert_eq!(run_package(&source, &[("s.atto", shared)]), Some(42));
    for bad in [
        "internal pub fnc f(): int { return 1; }",
        "internal define pub class C as pub val int n; end",
        "internal mtd (C c) f(): int { return 1; }",
        "pub internal fnc f(): int { return 1; }",
        "define module m as internal fnc f(): int { return 1; } end",
    ] {
        let source = format!("{bad}\npub fnc main(): int {{ return 1; }}");
        refused(&source, &[]);
    }
}

#[test]
fn one_namespace_holds_a_name_once() {
    let source = |own: &str| format!("{IMPORT}\n{own}\npub fnc main(): int {{ return 1; }}");
    for (own, other) in [
        (
            "fnc f(int n): int { return n; }",
            "fnc f(int m): int { return 0; }",
        ),
        (
            "fnc f(int n): int { return n; }",
            "pub fnc f(int n): int { return n; }",
        ),
        (
            "internal fnc f(int n): int { return n; }",
            "fnc f(int n): int { return n; }",
        ),
        (
            "define class C as pub val int n; end",
            "define pub class C as pub val int n; end",
        ),
        (
            "define class C as pub val int n; end",
            "define enum C as One, Two end",
        ),
        ("", "pub fnc main(): int { return 2; }"),
    ] {
        let error = refused(&source(own), &[("s.atto", other)]);
        assert!(error.contains("E_DUPLICATE_NAME"), "{own} {other}: {error}");
        assert!(error.contains("s.atto"), "{error}");
        // A file on its own shares no names.
        let alone = format!("use file namespace;\n{other}");
        compile_package(&source(own), &[("s.atto", &alone)]).expect(own);
    }
    for (own, other) in [
        (
            "fnc f(int n): int { return n; }",
            "fnc f(bool b): int { return 0; }",
        ),
        (
            "internal fnc f(): int { return 1; }",
            "internal fnc f(): int { return 2; }",
        ),
    ] {
        compile_package(&source(own), &[("s.atto", other)]).expect(own);
    }
    // Two files that the program imports from elsewhere share a namespace too.
    let both = "import namespace a from \"./sub/a.atto\";
        import namespace b from \"./sub/b.atto\";
        pub fnc main(): int { return a.f() + b.f(); }";
    let file = "pub fnc f(): int { return 1; }";
    let error = refused(both, &[("sub/a.atto", file), ("sub/b.atto", file)]);
    assert!(error.contains("E_DUPLICATE_NAME"), "{error}");
}

#[test]
fn error_classes_follow_the_same_rules() {
    let shared = "define class Missing extends Error as pub val int id; end
        fnc find(int id): int { throw! new Missing(\"no\", id); }";
    let caught = "try { return s.find(7); } catch (s.Missing e) { return e.id; }";
    let source = program(IMPORT, caught);
    assert_eq!(run_package(&source, &[("s.atto", shared)]), Some(7));
    let hidden = shared.replacen("define", "internal define", 1);
    assert!(refused(&source, &[("s.atto", &hidden)]).contains("private class Missing"));
    let twice = program(
        &format!("{IMPORT}\ndefine class Missing extends Error as end"),
        "return 1;",
    );
    assert!(refused(&twice, &[("s.atto", shared)]).contains("E_DUPLICATE_NAME: Missing"));
}

# Extension methods on int and bool: real compile, link and run.
# The shared cases live in atto-platform-conformance/fixtures/extension-methods-v1.
# This file covers what is specific to this compiler. Run via CTest.
if(NOT EXISTS "${COMPILER}" OR NOT DEFINED WORK OR NOT CLANG OR NOT DEFINED RUNTIME OR NOT DEFINED INCLUDE)
    message(FATAL_ERROR "COMPILER, CLANG, RUNTIME, INCLUDE and an isolated WORK directory required")
endif()
file(REMOVE_RECURSE "${WORK}")
file(MAKE_DIRECTORY "${WORK}")

set(objects "")
foreach(source IN LISTS RUNTIME)
    get_filename_component(object "${source}" NAME_WE)
    set(object "${WORK}/${object}.o")
    execute_process(COMMAND "${CLANG}" -c "-I${INCLUDE}" "${source}" -o "${object}"
        RESULT_VARIABLE rc ERROR_VARIABLE err TIMEOUT 60)
    if(NOT rc STREQUAL "0")
        message(FATAL_ERROR "runtime compile failed: ${err}")
    endif()
    list(APPEND objects "${object}")
endforeach()

set(prelude [=[
extension mtd (int self) inc(): int { return self + 1; }
extension mtd (int self) plus(int a, int b): int { return self + a * 10 + b; }
extension mtd (int self) even(): bool { return Integer.div_trunc(self, 2) * 2 == self; }
extension mtd (int self) add(int k): int { return self + k; }
extension mtd (int self) get(int k): int { return self - k; }
extension mtd (bool self) num(): int { if self { return 1; } return 0; }
]=])

function(compile name declarations body)
    file(WRITE "${WORK}/${name}.atto"
        "${prelude}${declarations}\npub fnc main(): int {\n${body}\n}\n")
    execute_process(COMMAND "${COMPILER}" "${WORK}/${name}.atto"
        RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 20)
    set(rc "${rc}" PARENT_SCOPE)
    set(out "${out}" PARENT_SCOPE)
    set(err "${err}" PARENT_SCOPE)
    set_property(GLOBAL APPEND PROPERTY programs "${name}")
endfunction()

function(runs name expected declarations body)
    compile("${name}" "${declarations}" "${body}")
    if(NOT rc STREQUAL "0")
        message(FATAL_ERROR "${name}: rejected: ${err}")
    endif()
    file(WRITE "${WORK}/${name}.ll" "${out}")
    execute_process(COMMAND "${CLANG}" -O0 -Wno-override-module "${WORK}/${name}.ll"
            ${objects} -o "${WORK}/${name}"
        RESULT_VARIABLE rc ERROR_VARIABLE err TIMEOUT 60)
    if(NOT rc STREQUAL "0")
        message(FATAL_ERROR "${name}: link failed: ${err}")
    endif()
    execute_process(COMMAND "${WORK}/${name}" RESULT_VARIABLE rc OUTPUT_VARIABLE out TIMEOUT 20)
    if(NOT rc STREQUAL "${expected}")
        message(FATAL_ERROR "${name}: exited ${rc}, expected ${expected}: ${out}")
    endif()
endfunction()

function(rejects name diagnostic declarations body)
    compile("${name}" "${declarations}" "${body}")
    if(NOT rc STREQUAL "1" OR NOT out STREQUAL "" OR NOT err MATCHES "${diagnostic}")
        message(FATAL_ERROR "${name}: expected ${diagnostic}: ${rc} ${out} ${err}")
    endif()
endfunction()

# One program, so one executable. It prints the number of each wrong check.
runs(accepted 0 [=[
declare type Code = int;
extension mtd (Code self) twice(): int { return self + self; }
define mtd half on Code(): int { return Integer.div_trunc(self, 2); }
extension mtd (int self) ev(): bool { if self == 0 { return true; } return (self - 1).od(); }
extension mtd (int self) od(): bool { if self == 0 { return false; } return (self - 1).ev(); }
extension mtd (int self) nothing(): void { return; }
extension mtd (int self) label(): string { if self == 5 { return "five"; } return "other"; }
fnc check(int id, bool ok): int { if ok { return 0; } else { stdio.println(id); return 1; } }
fnc id(int a): int { return a; }
fnc payload(Option<int> o): int { return o.unwrap().inc(); }
fnc branch(int n): int { if n.even() { return 1.inc(); } else { return n.plus(0, 6); } }
fnc loops(): int {
    let s = 0;
    for (let int i = 0; i < 3; i = i.inc()) { s = s.plus(0, i.inc()); }
    return s;
}
fnc arrays(): int {
    let mut Array<int> v = new Array<int>();
    v.add(4.inc());
    v.add(40.add(0));
    return v.get(0.add(0)).add(v.get(1)).add(v.size);
}
define class Cell as pub let int value=42; pub next(): int { return self.value.inc(); } end
fnc fields(): int { let Cell c = new Cell(); return c.value.inc() + c.next().inc(); }
]=] [=[
val n = 4;
val a = n.inc();
val c: Code = 7;
val inc = 2;
n.inc();
(n + 1).nothing();
5.nothing();
return check(1, a.inc() == 6)
    + check(2, 20 + -5.inc() + (-1).inc() == 14)
    + check(3, (n > 3).num() == 1)
    + check(4, (n.even() ? 10 : 20).inc() == 11)
    + check(5, id(5).inc() == 6)
    + check(6, c.inc() == 8)
    + check(7, 7.twice().inc() == 15)
    + check(8, c.half().inc() == 4)
    + check(9, payload(Some(5)) == 6)
    + check(10, fields() == 87)
    + check(11, arrays() == 47)
    + check(12, 5.plus(b: 9, a: 14) == 154)
    + check(13, branch(3) == 9)
    + check(14, loops() == 6)
    + check(15, 10.ev())
    + check(16, inc.inc() == 3)
    + check(17, 4.inc().label() == "five");]=])

rejects(template_hole "E_TYPE: unknown member 'nope' on int" "" [=[stdio.println(`${5.nope()}`); return 0;]=])
rejects(string_receiver "E_TYPE: extension method 'inc' is declared for int, not string" "" "val s = \"a\"; return s.inc();")
rejects(option_receiver "unsupported native sum method" "fnc f(Option<int> o): int { return o.inc(); }" "return f(Some(5));")
rejects(void_receiver "E_TYPE: 'inc' needs a receiver" "extension mtd (int self) show(): void { return; }" "return 5.show().inc();")
rejects(unknown_on_local "E_TYPE: unknown member 'nope' on bool" "" "val n = true; return n.nope();")
rejects(unknown_on_literal "E_TYPE: unknown member 'nope' on int" "" "return 5.nope();")
rejects(field_on_literal "E_TYPE: unknown member 'size' on int" "" "return (5).size;")
rejects(uncalled_literal "E_UNSUPPORTED: 'inc' is an extension method" "" "val f = 5.inc; return 0;")
rejects(shift_assign_self "E_IMMUTABLE_REBIND" "extension mtd (int self) bad(): int { self <<<= 1; return self; }" "return 0;")
rejects(second_self "EXTENSION_SELF_SHADOW" "extension mtd (int self) bad(int self): int { return self; }" "return 0;")
rejects(self_outside_method "expected int expression" "" "return self;")
rejects(alias_extension_first "E_DUPLICATE" "declare type Code = int;
define mtd two on Code(): int { return self; }
extension mtd (int self) two(): int { return self; }" "return 0;")
rejects(alias_extension_second "E_DUPLICATE" "declare type Code = int;
define mtd inc on Code(): int { return self; }" "return 0;")
rejects(own_class "E_EXTENSION_OWNED" "extension mtd (Cell self) bad(): int { return 1; }
define class Cell as pub let int value=42; end" "return 0;")
rejects(string_extension "E_UNSUPPORTED" "extension mtd (string self) bad(): int { return 1; }" "return 0;")
rejects(generic_extension "E_UNSUPPORTED" "extension mtd (int self) bad<T>(): int { return 1; }" "return 0;")
rejects(generated_name "unsupported" "" "return $extension$inc(1);")

# Imports. Every program below can use these files.
file(WRITE "${WORK}/ints.atto" [=[
use namespace ints;
import extension twice from "./middle.atto";
pub extension mtd (int self) inc(): int { return self.one() + self; }
pub extension mtd (int self) plus(int a, int b): int { return self.twice() + a * 10 + b; }
extension mtd (int self) one(): int { return 1; }
pub fnc double(int n): int { return n * 2; }
fnc hidden(int n): int { return n; }
]=])
# An import cycle, and a private one() that differs from the one in ints.atto.
file(WRITE "${WORK}/middle.atto" [=[
import extension inc from "./ints.atto";
pub extension mtd (int self) twice(): int { return self.inc() * 2 - self.one(); }
extension mtd (int self) one(): int { return 2; }
]=])
file(WRITE "${WORK}/bools.atto" [=[
pub extension mtd (bool self) inc(): int { if self { return 1; } return 0; }
pub extension mtd (bool self) flip(): bool { return !self; }
pub fnc yes(): bool { return true; }
pub fnc some(int n): Option<int> { return Some(n); }
]=])
file(WRITE "${WORK}/shapes.atto" [=[
define module Shapes as
pub define class Cell as pub let int value=42; pub next(): int { return self.value + 1; } end
pub extension mtd (int self) area(): int { return self * self; }
extension mtd (int self) secret(): int { return self; }
end
]=])
file(WRITE "${WORK}/bad.atto" [=[
import extension inc from "./ints.atto";
pub extension mtd (int self) worse(): int { return true.inc(); }
]=])
file(WRITE "${WORK}/ns_class.atto" [=[
use namespace shapes;
pub define class Cell as pub let int value=42; end
]=])

set(prelude [=[
import fnc double as inc, extension inc from "./ints.atto";
import extension [plus, inc as up] from "./ints.atto";
import extension (inc, flip), fnc some from "./bools.atto";
import fnc yes from "./bools.atto";
import module Shapes from "./shapes.atto";
extension mtd (int self) one(): int { return 9; }
fnc check(int id, bool ok): int { if ok { return 0; } else { stdio.println(id); return 1; } }
]=])
runs(imported 0 "" [=[
val n = 4;
let Shapes.Cell c = new Shapes.Cell();
return check(1, n.inc() == 5)
    + check(2, inc(4) == 8)
    + check(3, inc(4).up().inc() == 10)
    + check(4, yes().flip().inc() == 0)
    + check(5, 3.plus(b: 1, a: 2) == 27)
    + check(6, some(5).unwrap().inc() == 6)
    + check(7, n.one() == 9)
    + check(8, c.value.inc() + c.next().inc() == 87)
    + check(9, Shapes.area(7).inc() == 50);]=])

# Rejections: file "imports", then the body of main.
function(rejects_import name diagnostic imports body)
    set(prelude "${imports}\n")
    rejects("${name}" "${diagnostic}" "" "${body}")
endfunction()
set(inc "import extension inc from \"./ints.atto\";")
rejects_import(not_activated_by_fnc "E_TYPE: unknown member 'inc'" "import fnc double from \"./ints.atto\";" "return 4.inc();")
rejects_import(not_activated_by_module "E_TYPE: unknown member 'area'" "import module Shapes from \"./shapes.atto\";" "return 4.area();")
rejects_import(private_through_module "private" "import module Shapes from \"./shapes.atto\";" "return Shapes.secret(4);")
rejects_import(imported_twice "E_DUPLICATE" "${inc}\n${inc}" "return 0;")
rejects_import(alias_conflict "E_DUPLICATE" "import extension inc, plus as inc from \"./ints.atto\";" "return 0;")
rejects_import(conflicts_with_local "E_DUPLICATE" "${inc}\nextension mtd (int self) inc(): int { return 1; }" "return 0;")
rejects_import(conflicts_with_alias_method "E_DUPLICATE" "${inc}\ndeclare type Code = int;\ndefine mtd inc on Code(): int { return self; }" "return 0;")
rejects_import(reserved_alias "E_EXTENSION_SHADOWS_MEMBER" "import extension inc as apply from \"./ints.atto\";" "return 0;")
rejects_import(function_as_extension "E_IMPORT_KIND" "import extension double from \"./ints.atto\";" "return 0;")
rejects_import(extension_as_function "E_IMPORT_KIND" "import fnc inc from \"./ints.atto\";" "return 0;")
rejects_import(private_extension "E_PRIVATE" "import extension one from \"./ints.atto\";" "return 0;")
rejects_import(unknown_extension "E_UNBOUND" "import extension nope from \"./ints.atto\";" "return 0;")
rejects_import(no_re_export "E_UNBOUND" "import extension twice from \"./ints.atto\";" "return 0;")
rejects_import(called_as_function "E_UNBOUND" "${inc}" "return inc(1);")
rejects_import(no_common_receiver "declared for int and bool, not string" "${inc}\nimport extension inc from \"./bools.atto\";" "val s = \"a\"; return s.inc();")
rejects_import(error_in_dependency "bad.atto: E_TYPE" "import extension worse from \"./bad.atto\";" "return 1.worse();")
rejects_import(kind_not_repeated "E_SYNTAX: a mixed import list" "import fnc double, hidden, extension inc from \"./ints.atto\";" "return 0;")
rejects_import(other_mixed_kind "E_UNSUPPORTED: 'import class'" "import extension inc, class Cell from \"./ints.atto\";" "return 0;")
rejects_import(package_source "E_UNSUPPORTED" "import extension inc from pkg \"@a.b.c\";" "return 0;")
rejects_import(namespaced_class "NAMESPACE_RUNTIME_BACKEND_UNSUPPORTED" "import class Cell from \"./ns_class.atto\";" "return 0;")
rejects_import(private_namespaced_function "private imported function 'hidden'" "import fnc hidden from \"./ints.atto\";" "return 0;")
# `extension` stays an ordinary name here, not an import kind.
rejects_import(extension_as_name "expected 'module'" "import extension from \"./ints.atto\";" "return 0;")

get_property(programs GLOBAL PROPERTY programs)
list(LENGTH programs count)
message(STATUS "PASS: ${count} extension method programs")

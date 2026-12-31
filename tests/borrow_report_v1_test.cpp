// Host-only: atto-borrow-backend-report-v1 export from the LLVM frontend
// (BorrowReportV1). No LLVM IR is emitted. The master checker
// (atto-lang/atto-borrow-checker.rs) re-verifies these records; this test
// pins the record shape and the lowering of the admitted profile.
#include "oreslang/types/BorrowReportV1.hpp"

#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>

namespace {

int failures = 0;

void expect(bool ok, const std::string& what, const std::string& detail) {
    if (ok) return;
    ++failures;
    std::cerr << "FAIL: " << what << "\n  " << detail << "\n";
}

std::string record(const std::string& report, const std::string& function) {
    std::istringstream lines(report);
    std::string line;
    while (std::getline(lines, line))
        if (line.find("\"function\":\"" + function + "\"") != std::string::npos) return line;
    return {};
}

bool has(const std::string& s, const std::string& needle) {
    return s.find(needle) != std::string::npos;
}

const std::string kSha = "0123456789abcdef0123456789abcdef01234567";

} // namespace

int main() {
    using oreslang::borrow_report::report;
    using oreslang::borrow_report::code_of;

    // A borrowed formal is a loan on caller storage; a call that passes a
    // class owner to it is a call-scoped loan.
    const std::string loans = report(
        "define class Player as\n  pub let int health = 100;\nend\n"
        "fnc damage(borrow mut Player player): void {\n"
        "  player.health = player.health - 10;\n  return;\n}\n"
        "pub fnc main(): int {\n  let mut Player player = new Player();\n"
        "  damage(rt mut borrow player);\n  return player.health;\n}\n",
        "loans.atto", kSha);
    const std::string damage = record(loans, "damage");
    expect(has(damage, "\"schema\":\"atto-borrow-backend-report-v1\"") &&
               has(damage, "\"backend\":\"llvm\"") &&
               has(damage, "\"local\":{\"verdict\":\"accept\",\"code\":null}") &&
               has(damage, "\"mir\":{\"version\":\"atto-borrow-mir-v1\""),
           "accepted function exports canonical MIR", damage);
    expect(has(damage, "{\"op\":\"Borrow\",\"owner\":1,\"loan\":1,\"kind\":\"Mutable\"}") &&
               has(damage, "{\"op\":\"ReadThrough\",\"owner\":1,\"loan\":1}") &&
               has(damage, "{\"op\":\"WriteThrough\",\"owner\":1,\"loan\":1}") &&
               has(damage, "{\"op\":\"EndBorrow\",\"loan\":1}"),
           "borrowed formal reads and writes through its loan", damage);
    const std::string main_record = record(loans, "main");
    expect(has(main_record, "{\"op\":\"Init\",\"owner\":1,\"copy\":false,\"send\":false}") &&
               has(main_record, "{\"op\":\"Borrow\",\"owner\":1,\"loan\":1,\"kind\":\"Mutable\"}") &&
               has(main_record, "{\"op\":\"EndBorrow\",\"loan\":1}") &&
               has(main_record, "{\"op\":\"Read\",\"owner\":1}"),
           "class owner, call-scoped loan, field read", main_record);

    // if / else is a structured CFG: test block with two successors and a join.
    const std::string branches = report(
        "pub fnc main(): int {\n  let int k = 1;\n"
        "  if k > 0 { k = k + 1; } else { k = k - 1; }\n  return k;\n}\n",
        "if.atto", kSha);
    const std::string branch = record(branches, "main");
    expect(has(branch, "\"mir\":{") && has(branch, "\"successors\":[1,2]") &&
               has(branch, "\"successors\":[3]") && has(branch, "{\"op\":\"Write\",\"owner\":1}"),
           "if/else exports test, arms and join", branch);

    // The checker's rejection is attributed to the function being checked.
    const std::string conflict = report(
        "define class Pair as\n  pub let int left = 20;\n  pub let int right = 22;\nend\n"
        "fnc inspect(borrow mut Pair a, int b): int { return a.left + b; }\n"
        "pub fnc main(): int {\n  let mut Pair pair = new Pair();\n"
        "  return inspect(rt mut borrow pair, pair.right);\n}\n",
        "conflict.atto", kSha);
    const std::string rejected = record(conflict, "main");
    expect(has(rejected, "\"verdict\":\"reject\",\"code\":\"E_BORROW\"") && has(rejected, "\"mir\":{"),
           "rejected function keeps its MIR and an ownership family code", rejected);
    expect(has(record(conflict, "inspect"), "\"verdict\":\"accept\""),
           "functions checked before the failure are accepted", conflict);

    // Parse failures are module-level non-ownership rejects.
    const std::string parse = report("pub fnc main(: int {", "e.atto", kSha);
    const std::string module = record(parse, "<module>");
    expect(has(module, "\"verdict\":\"reject\"") &&
               has(module, "\"mirUnavailable\":\"rejected before ownership analysis\""),
           "parse error is a module record", parse);

    // Outside the profile: a reason, never a partial MIR.
    const std::string loop = report(
        "pub fnc main(): int {\n  let int k = 0;\n  loop { k = k + 1; if k > 3 { break; } }\n  return k;\n}\n",
        "loop.atto", kSha);
    const std::string unexported = record(loop, "main");
    expect(unexported.empty() || (has(unexported, "\"mirUnavailable\":") && !has(unexported, "\"mir\":{")),
           "unsupported statements fail closed", loop);

    expect(code_of("E_IMMUTABLE_REBIND: cannot reassign") == "E_IMMUTABLE_REBIND", "explicit code prefix", "");
    expect(code_of("ownership violation: use-after-move class field") == "E_MOVED", "move family", "");
    expect(code_of("ownership violation: field read conflicts with active mutable borrow") == "E_BORROW",
           "conflict is a borrow family code even when it mentions mutability", "");
    expect(code_of("cannot mutably borrow immutable owner 'p'") == "E_MUTABILITY", "mutability family", "");
    expect(code_of("by-value class parameter 'c' requires exclusive borrow or proven move/drop lowering") ==
               "E_LLVM_PROFILE_LIMIT",
           "a lowering limit is not an ownership verdict", "");

    if (failures) {
        std::cerr << failures << " failure(s)\n";
        return EXIT_FAILURE;
    }
    std::cout << "borrow_report_v1: ok\n";
    return EXIT_SUCCESS;
}

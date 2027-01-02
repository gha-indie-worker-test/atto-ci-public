#!/usr/bin/env python3
"""Compile and run the general actor programs in contracts/mail-actors-v1.

Every accepted program is linked into one executable, so `--aot RID` checks all
of them with a single Native AOT publish. Rejected programs must fail in the
compiler and leave no output file."""

import argparse
import concurrent.futures
import os
from pathlib import Path
import subprocess
import sys
import tempfile

REPO = Path(__file__).resolve().parents[1]
PROGRAMS = REPO / "contracts/mail-actors-v1"


def saved_locals(n):
    even, text = n % 2 == 0, f"é😀-{n}"
    return f"{n} {str(even).lower()} true [] {text}{-n} {10 * n} {8 * n}"


SAVED_LOCALS = {saved_locals(n) for n in range(1, 9)}
# name: (exit code, lines in order, or a set when actors may interleave)
EXPECTED = {
    "array-state": (0, ["100021", "300105", "600314", "rows 3"]),
    "array-state-columns-wait": (0, ["20: 3 1040 21240", "100: 23260 1200 22200", "200: 24300 1400 23400"]),
    "array-state-in-place": (0, ["0 71234", "2 71234", "4 71234", "6 71234", "7 71268", "9 71369"]),
    "array-state-interleaved": (0, ["20: 300 150 20 200", "150: 301 151 21 201 1500", "300: 301 151 21 201 1500 3000"]),
    "array-state-kinds": (0, ["x t 3 +202 -103", "xx t f 3 3 +202 -103 +204 -105",
                              "xxx t f f 3 3 3 +202 -103 +204 -105 +206 -107"]),
    "array-state-limit": (0, ["5", "11", "12"]),
    "array-state-private": (0, {"4103", "7101", "4202"}),
    "array-state-restart": (0, ["1 40 2", "12 80 4", "125 120 9"]),
    "double-kept": (0, {"kept 2.5 5.208333333333333 0.625 5.0", "kept -0.0 0.0 -0.0 -0.0",
                        "kept Infinity Infinity Infinity Infinity", "kept 0.2 0.4166666666666667 0.05 -0.0",
                        "-0.0 0.125 0.525", "0.3333333333333333 0.5 1.125"}),
    "double-values": (0, ["at -0.8", "1.6", "Infinity", "NaN", "2.0", "1.0e17", "1.0e-5"]),
    "receive-frames": (0, ["all kept their locals"]),
    "recursion-limit": (0, {"1 depth 300", "2 depth 300", "other 1"}),
    "await-steps": (0, {"1: 99", "2: 99", "3: 99", "4: 99", "5: 99", "6: 100", "7: 100", "printing is not an await"}),
    "request-failed-turn-send": (2, ["sink got 4"]),
    "stage-failed-turn-send": (0, {"a", "sink got a"}),
    "failed-turn-send": (0, ["room for 512", "sink got 5", "sink got 6", "sink got 7", "seen 3"]),
    "attached-state": (0, ["1", "3"]),
    "attached-initializer": (0, ["1"]),
    "commit-order": (0, {"0", "400"}),
    "enum-messages": (0, {"1", "fire 7", "2", "clear", "idle", "hall", "4", "urgent"}),
    "pass-target-lists": (0, ["111"] * 4),
    "private-heaps": (0, {"a19:a", "b19:b"}),
    "restart-fields": (0, ["5", "1", "110", "7", "2", "120"]),
    "restart-skips-init": (0, ["init", "1110", "1211"]),
    "start-hooks-and-methods": (0, {"ready", "spawned", "small -1", "tens 121", "large 178"}),
    "target-list-errors": (1, ["0", "1", "0", "3"]),
    "target-lists": (7, {"130", "5", "3", "1005", "2005", "3005"}),
    "unused-slot": (0, ["TERMINATED: actor Sink has ended"]),
    "bounded-mailbox": (0, ["refused some"]),
    "critical-read-write": (0, {"5", "7"}),
    "many-actors": (0, ["full"] * 100),
    "methods-and-fifo": (0, ["0", "1", "2", "3"]),
    "out-of-line-methods": (0, {"2", "4"}),
    "output-keeps-turn": (0, [letter + str(i) for i in range(40) for letter in "abcd"]),
    "overlapping-receives": (0, ["start 300", "start 150", "start 20", "end 20 done 1", "end 150 done 2", "end 300 done 3"]),
    "references-and-union-mail": (0, {"number:1#0", "two:0#1", "number:3#2", "boss done"}),
    "restart-budget": (2, []),
    # main reports the closed mailbox while the actor is still working.
    "restart-stored-state": (0, {"on_start", "101", "saw 1", "106", "saw 5", "tear_down",
                                 "CLOSED: actor Counter is stopping", "TERMINATED: actor Counter has ended"}),
    "class-mail": (0, {"1é;😀/3:xlowred-3,4,7true", "-2/57;green0,9,7false", "counted 42", "nothing", "int 5"}),
    "class-mail-reply": (0, {"answer 49", "asker has ended", "answer 81"}),
    "class-mail-containers": (0, ["-12 2b;falsefalse", "494500 3truetrue"]),
    "saved-owned-values": (0, ["1lent3lent:11high14,-1,3,3", "no 1 -1é1", "2lent3lent:12high24,-1,3,3", "ok 2 10é2"]),
    "saved-errors": (0, {"1Errorfirsttrue", "2Errorfalse", "Error plain 1 -79é12true", "err no é1", "caught 1",
                         "Error plain 2 -158é22true", "ok 2", "caught 2"}),
    "saved-errors-off-gc-heap": (0, {"1", "2", "3", "4"}),
    "saved-interfaces": (0, {"plain 12fixed71", "truefixed", "é2 24sub2141", "truesub2"}),
    "saved-interfaces-off-gc-heap": (0, {"1", "2", "3", "4"}),
    "saved-large-array": (0, ["604999450000", "after"]),
    "saved-owned-off-gc-heap": (0, {str(n * 12500) for n in range(1, 5)}),
    "queued-class-off-gc-heap": (0, ["seen 400"]),
    "queued-class-dropped": (2, ["got this"]),
    "saved-class-off-gc-heap": (0, {str(n) for n in range(1, 9)}),
    "queued-mail-off-gc-heap": (0, ["seen 400"]),
    "queued-mail-freed": (0, ["seen 300"]),
    "queued-mail-dropped": (2, ["got this"]),
    "saved-enum-mail": (0, {f"é1:2;{level}g" for level in range(70)} | {"clear", "garage", "hall"}),
    "saved-locals": (0, SAVED_LOCALS),
    "saved-text-mail": (0, {"|", "a|a", "é😀|é😀", "0123456789" * 4 + "|" + "0123456789" * 4}),
    "saved-frames-reused": (0, {"5000", "10000", "15000", "20000"}),
    "saved-frames-for-of": (0, ["at 4", "at 5", "at 6", "at 15"]),
    "saved-frames-tasks": (0, {"1 12", "2 23", "3 34"}),
    "saved-frames-deep": (0, {"2500 2500", "2501 2501"}),
    "saved-frames-off-gc-heap": (0, {"1", "2", "3", "4"}),
    "saved-frames-restart": (0, ["value 60 done 1", "value 120 done 2", "value 180 done 3"]),
    "serial-receives": (0, ["start 300", "end 300 done 1", "start 150", "end 150 done 2", "start 20", "end 20 done 3"]),
    "spawn-inside-actor": (0, ["true"]),
    "supervised-children": (0, ["360"] + ["leaf stops"] * 8 + ["root stops", "tally stops"]),
    "text-state": (0, ["ab", "abcdefghijklmnopqrstuvwxyz0123456789-é", "abcdefghijklmnopqrstuvwxyz0123456789-é"]),
    "text-array-state": (0, ["first was renamed by 牛乳を買う, twice",
                             "[ ] renamed by b, twice; [ ] b!; 牛乳を買う,,b,,",
                             "first was renamed by b, twice",
                             "[x] renamed by c, twice; [ ] b!; [ ] c!; 牛乳を買う,,b,,c,,",
                             "first was renamed by c, twice",
                             "[ ] renamed by d, twice; [ ] d!; [ ] c!; gone,,b,,c,,d,,",
                             "first was renamed by d, twice",
                             "[x] renamed by e, twice; [ ] e!; [ ] c!; gone,,b,,c,,d,,e,,",
                             "one e,b,",
                             "first was 牛乳を買う!",
                             "[x] renamed by e, twice; [ ] e!; [ ] c!; one e,b,",
                             "left one e,b,"]),
    "text-array-state-restart": (0, ["turn 1, 40 row 0 of 1+1 / row 39 of 1", "turn 1,turn 2, 80 row 0 of 1+1+2 / row 39 of 2",
                                     "turn 1,turn 2,turn 5, 120 row 0 of 1+1+2+5 / row 39 of 5"]),
    "text-array-state-reuse": (0, ["173231622 " + "0123456789abcdef" * 16, "0123456789abcdef" * 16 + "2190005"]),
}
# While they wait, these programs may keep at most 6 MiB on the .NET heap. The
# Strings that wait in them are 8 MB (saved) and 24 MB (queued).
GC_CHECK = """if (args[0].EndsWith("-off-gc-heap"))
    _ = System.Threading.Tasks.Task.Run(async () =>
    {
        await System.Threading.Tasks.Task.Delay(1000);
        long bytes = System.GC.GetTotalMemory(forceFullCollection: true);
        if (bytes <= 6 << 20) return;
        System.Console.Error.WriteLine($"{bytes} bytes on the .NET heap");
        System.Environment.Exit(70);
    });
"""
# Every way for an actor and its mail to end must give the native memory back.
LEAK_CHECK = """
long left = Ores.Net.Runtime.ActorArenaBudget.Process.ReservedBytes;
if (left == 0) return code;
System.Console.Error.WriteLine($"{left} bytes of native memory left");
return 71;
"""
STDIN = {"stage-failed-turn-send": "a\nthrow\n"}
REJECTED = {
    "array-state-escape": "STATE", "array-state-grown-in-loop": "BORROW", "array-state-migration": "STATE",
    "array-state-moved-out": "OWNERSHIP", "array-state-replaced-in-loop": "BORROW", "array-state-objects": "STATE",
    "array-state-write-in-read": "BORROW",
    "class-mail-changed": "BORROW", "class-mail-assigned": "OWNERSHIP",
    "actor-message-mismatch": "TYPE", "actor-ref-state-access": "PRIVATE", "bare-receive-type": "",
    "critical-read-mutation": "OWNERSHIP", "critical-state-escape": "STATE", "critical-suspension": "STATE",
    "direct-state-in-mtd": "SEALED", "direct-state-in-receive": "SEALED", "immutable-critical-write": "STATE",
    "mtd-duplicate": "DUPLICATE", "nested-critical": "STATE",
    "state-never-initialized": "INIT", "state-without-using": "STATE", "unlinked-forward": "UNLINKED",
    "enum-guard-not-exhaustive": "EXHAUSTIVE", "enum-missing-variant": "EXHAUSTIVE",
    "integer-match-no-default": "EXHAUSTIVE", "init-assigns-twice": "INIT", "init-sends": "STATE",
    "init-sets-on-one-path": "INIT", "ordinary-assign-val": "OWNERSHIP", "postfix-error-type": "TYPE",
    "receives-mismatch": "TYPE", "slot-spawned-twice": "MOVED", "targets-field-unset": "INIT",
    "targets-in-critical": "STATE", "targets-owned-payload": "TYPE", "targets-read-field": "SEALED",
    "targets-replaced": "OWNERSHIP", "targets-state-read": "SEALED", "targets-unmarked-slot": "OWNERSHIP",
    "targets-unmarked-spawn": "OWNERSHIP", "targets-taken-in-loop": "OWNERSHIP", "targets-unused-report": "UNUSED", "targets-used-after-take": "MOVED",
    "targets-without-effect": "STATE", "targets-wrong-actor": "TYPE", "targets-wrong-payload": "TYPE",
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"))
    parser.add_argument("--aot", metavar="RID", help="publish with Native AOT and run the native executable")
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--only", default="", help="only programs with this text in their name")
    args = parser.parse_args()
    found = {kind: {path.stem for path in (PROGRAMS / kind).glob("*.atto")} for kind in ("pass", "reject")}
    assert found == {"pass": set(EXPECTED), "reject": set(REJECTED)}, "program list and expectations differ"
    for table in (EXPECTED, REJECTED):
        for name in [name for name in table if args.only not in name]:
            del table[name]
    compiler = REPO / "compiler/Ores.Net.Compiler"
    subprocess.run([args.dotnet, "build", str(compiler), "-c", "Release", "-v", "q"], check=True)

    with tempfile.TemporaryDirectory(prefix="atto-net-mail-actors-") as directory:
        work = Path(directory).resolve()

        def emit(kind, name):
            source, out = PROGRAMS / kind / f"{name}.atto", work / f"{name}.g.cs"
            result = subprocess.run([args.dotnet, "run", "--project", str(compiler), "-c", "Release", "--no-build", "--",
                                     "emit-owned-nominal-modules-csharp", str(source), "--root", str(source.parent),
                                     "--out", str(out)], capture_output=True, text=True)
            return result, out

        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            for name, (result, out) in zip(REJECTED, pool.map(lambda name: emit("reject", name), REJECTED)):
                assert result.returncode != 0 and not out.exists(), f"{name}: compiler accepted an invalid program"
                assert f"NET_NOMINAL_{REJECTED[name]}" in result.stderr, f"{name}: {result.stderr}"
            cases = []
            for name, (result, out) in zip(EXPECTED, pool.map(lambda name: emit("pass", name), EXPECTED)):
                assert result.returncode == 0, f"{name}: {result.stderr}"
                space = "Guest_" + name.replace("-", "_")
                code = out.read_text(encoding="utf-8")
                assert "namespace Oreslang.Generated;" in code
                out.write_text(code.replace("namespace Oreslang.Generated;", f"namespace {space};"), encoding="utf-8")
                cases.append(f'    "{name}" => await {space}.NominalProgram.RunAsync(),')
        (work / "Program.cs").write_text(GC_CHECK + "int code = checked((int)(args[0] switch\n{\n" + "\n".join(cases) +
                                         "\n    _ => 99L\n}));\n" + LEAK_CHECK)
        runtime = REPO / "runtime/Ores.Net.Runtime.Http/Ores.Net.Runtime.Http.csproj"
        (work / "MailActors.csproj").write_text(f"""<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable>
    {"<PublishAot>true</PublishAot>" if args.aot else ""}</PropertyGroup>
  <ItemGroup><ProjectReference Include="{runtime}" /></ItemGroup>
</Project>
""")
        command = [args.dotnet, "publish" if args.aot else "build", str(work), "-c", "Release", "-v", "q", "-o", str(work / "out")]
        subprocess.run(command + (["-r", args.aot] if args.aot else []), check=True)
        launch = [str(work / "out/MailActors")] if args.aot else [args.dotnet, str(work / "out/MailActors.dll")]

        def check(name):
            code, lines = EXPECTED[name]
            result = subprocess.run(launch + [name], input=STDIN.get(name, ""), capture_output=True, text=True, timeout=60)
            actual = result.stdout.splitlines()
            matches = set(actual) == lines if isinstance(lines, set) else actual == lines
            assert result.returncode == code and matches, f"{name}: exit {result.returncode}\n{result.stdout}\n{result.stderr}"

        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(check, list(EXPECTED) * args.rounds))
        # A device that cannot be polled is still a place to write to.
        if "text-state" in EXPECTED:
            with open(os.devnull, "wb") as sink:
                result = subprocess.run(launch + ["text-state"], stdin=subprocess.DEVNULL, stdout=sink,
                                        stderr=subprocess.PIPE, text=True, timeout=60)
            assert result.returncode == 0, f"output to {os.devnull}: exit {result.returncode}\n{result.stderr}"
    print(f"ATTO_NET_MAIL_ACTORS_PASS mode={'nativeaot' if args.aot else 'coreclr'} programs={len(EXPECTED)} "
          f"rejected={len(REJECTED)} rounds={args.rounds}")


if __name__ == "__main__":
    sys.exit(main())

"""Compile and execute single-turn actors. Pass an oresnet executable or its developer DLL."""
from pathlib import Path
import argparse
import re
import os
import hashlib
import subprocess
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
HASHES = {
    "ordinary": "87026edc454dc2c407ac0dc3a2a99264ed836ca9",
    "serial": "58e215da3962253d7a725b67f81e5bd88e54ee40",
}


def run(args, success=True, timeout=60):
    p = subprocess.run(args, capture_output=True, timeout=timeout)
    if (p.returncode == 0) != success:
        raise RuntimeError((args, p.returncode, p.stdout, p.stderr))
    return p


def verify(compiler, mode, native, extra):
    source = HERE / f"{mode}-lifecycle.atto"
    raw = source.read_bytes()
    blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
    if blob != HASHES[mode]:
        raise ValueError(f"source drift {mode}: {blob}")
    with TemporaryDirectory() as td:
        work = Path(td)
        cs = work / "Guest.cs"
        project = work / "Guest.csproj"
        runtime = ROOT / "runtime/Ores.Net.Runtime/Ores.Net.Runtime.csproj"
        project.write_text(f"""<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <DefineConstants>ATTO_LIFECYCLE_TRACE</DefineConstants>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup><ProjectReference Include="{escape(str(runtime))}" /></ItemGroup>
</Project>
""")
        original = raw.decode()
        short = " under workers"
        grouped = " with { supervisor = workers; }"
        chosen, alternate = (short, grouped) if mode == "ordinary" else (grouped, short)
        trial = work / "trial.atto"
        for before, after in [
            (chosen, ""),
            (chosen, " under missing"),
            (chosen, " with { supervisor = missing; }"),
            (chosen, short + grouped),
            (chosen, " with { supervisor = workers; supervisor = workers; }"),
            (chosen, " with { }"),
            (chosen, " under workers under workers"),
            ("spawn A1()", "spawn Other()"),
            ("worker.send(41);", "worker.send(9223372036854775807);"),
            ("await worker.get_ready();", ""),
            ("mail.value", "other.value"),
            ("ActorMail<int>", "ActorMail<bool>"),
            ("self.end();", ""),
            ("await worker.get_done();", ""),
            ("val reply =", "val worker ="),
            ("spawn A1()", "spawn A1() with limits"),
            ("worker.send(41);", "worker.send(41); worker.send(10);"),
        ]:
            if original.count(before) != 1:
                raise ValueError(before)
            trial.write_text(original.replace(before, after))
            rejected = run([*compiler, "emit-csharp", trial, "--out", cs], False)
            if rejected.returncode != 1 or b"oresnet:" not in rejected.stderr or cs.exists():
                raise RuntimeError((before, rejected))
        for before, after in [("mail", "cpu"), ("worker", "gpu"), ("reply", "quantum"),
                              ("A1", "cpu")]:
            trial.write_text(re.sub(r"\b" + before + r"\b", after, original))
            rejected = run([*compiler, "emit-csharp", trial, "--out", cs], False)
            if rejected.returncode != 1 or not any(why in rejected.stderr for why in (b"reserved binding", b"execution region")) or cs.exists():
                raise RuntimeError((before, rejected))
        underflow = original.replace("41", "-9223372036854775808").replace("+ 1", "+ -1")
        trial.write_text(underflow)
        rejected = run([*compiler, "check", trial], False)
        if b"reply overflow" not in rejected.stderr:
            raise RuntimeError(rejected)
        for path, expected in [(source, b"42"), (trial, b"-5")]:
            if path == trial:
                # Prove both the input and checked receive operand affect guest output.
                changed = original.replace(chosen, alternate).replace("41", "-14").replace("+ 1", "+ 9")
                trial.write_text(re.sub(r"\bworker\b", "peer", changed.replace("A1", "Other")))
            run([*compiler, "check", path])
            run([*compiler, "emit-csharp", path, "--out", cs])
            if native and path == source:
                out = work / "publish"
                run(["dotnet", "publish", project, "-c", "Release", "-r", "linux-x64",
                     "-p:PublishAot=true", "-o", out, *extra], timeout=600)
                cmd = [out / "Guest"]
                if not cmd[0].read_bytes().startswith(b"\x7fELF"):
                    raise RuntimeError("expected native Linux guest")
            else:
                run(["dotnet", "build", project, "-c", "Release", *extra], timeout=600)
                cmd = ["dotnet", work / "bin/Release/net10.0/Guest.dll"]
            for cap in ("0", "9", "01", "+1", "1 ", "bad", ""):
                denied = subprocess.run(cmd, capture_output=True, timeout=30,
                                        env={**os.environ, "ATTO_WORKERS_MAX_CHILDREN": cap})
                if (denied.returncode, denied.stdout, denied.stderr) != (1, b"", b"E_SPAWN_POLICY\n"):
                    raise RuntimeError((cap, denied))
            result = run(cmd, timeout=30)
            if result.stdout != expected or result.stderr.decode().splitlines() != [
                ("ready Serial" if mode == "serial" else "ready Concurrent"), "sent", "output", "done"
            ]:
                raise RuntimeError((path, result))
            print(mode, path.name, expected.decode(), result.stderr.decode().splitlines(), flush=True)
            cs.unlink()


def reject_invalid_siblings(compiler):
    original = (HERE / "siblings.atto").read_text()
    with TemporaryDirectory() as td:
        path = Path(td) / "bad.atto"
        cs = Path(td) / "bad.cs"
        for before, after in [
            ("val second =", "val first ="),
            ("val intermediate =", "val second ="),
            ("val result =", "val intermediate ="),
            ("second.get_ready()", "first.get_ready()"),
            ("second.send(intermediate.value)", "first.send(intermediate.value)"),
            ("second.send(intermediate.value)", "second.send(result.value)"),
            ("second.outputs", "first.outputs"),
            ("write(result.value)", "write(intermediate.value)"),
            ("second.get_done()", "first.get_done()"),
            ("supervisor = workers", "supervisor = first"),
            (" with { supervisor = workers; }", ""),
            ("28", "9223372036854775800"),
            ("+ 7", "+ -9223372036854775808"),
        ]:
            if original.count(before) != 1:
                raise ValueError(before)
            path.write_text(original.replace(before, after))
            failure = run([*compiler, "emit-csharp", path, "--out", cs], False)
            if failure.returncode != 1 or b"oresnet:" not in failure.stderr or cs.exists():
                raise RuntimeError((before, failure))
    print("Invalid sibling forwarding and ownership rejected", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("compiler", type=Path)
    parser.add_argument("--native", action="store_true")
    parser.add_argument("--mode", choices=list(HASHES))
    opts, extra = parser.parse_known_args()
    command = [opts.compiler.resolve()]
    if opts.compiler.suffix == ".dll":
        command.insert(0, "dotnet")
    os.environ["ATTO_WORKERS_MAX_CHILDREN"] = "1"
    reject_invalid_siblings(command)
    for mode in ([opts.mode] if opts.mode else HASHES):
        verify(command, mode, opts.native, extra)

"""Build real CLI-emitted guest assemblies and call them from a static host."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid

compiler, batch = map(Path.resolve, map(Path, sys.argv[1:]))
refs, calls = {}, []
compiled = rejected = probes = indices = bounds = 0


def compile_case(path, diagnostic=None):
    identity = 'AttoFp64' + uuid.UUID(bytes_le=hashlib.sha256(path.read_bytes()).digest()[:16]).hex
    target = work / (identity + '.dll')
    if identity not in refs:
        proc = subprocess.run(['dotnet', compiler, '--bounded-fp64-cil-v1', path, target],
                              capture_output=True, text=True, timeout=20)
        if diagnostic:
            if proc.returncode != 2 or not proc.stderr.startswith(diagnostic + ':') or target.exists():
                raise RuntimeError(f'{path}: expected {diagnostic}, got {proc.returncode} {proc.stderr}')
            return
        if proc.returncode or not target.is_file():
            raise RuntimeError(f'{path}: {proc.stderr}')
        refs[identity] = 'Guest' + str(len(refs))
    elif diagnostic:
        raise RuntimeError('conflicting expectations')
    return refs[identity] + '::AttoGenerated.Functions'


def host():
    aliases = '\n'.join(f'extern alias {a};' for a in refs.values())
    links = '\n'.join(f'<Reference Include="{n}"><HintPath>{n}.dll</HintPath><Aliases>{a}</Aliases></Reference>'
                      for n, a in refs.items())
    (work/'Check.csproj').write_text(f"""<Project Sdk="Microsoft.NET.Sdk">
      <PropertyGroup>
        <OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework>
        <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
      </PropertyGroup><ItemGroup>{links}</ItemGroup></Project>""")
    (work/'Program.cs').write_text(aliases + """
using System;
internal static class Check {
    private static void Equal(long got, long want, int n) {
        if (got != want) throw new Exception($"case {n}: expected {want}, got {got}");
    }
    private static void Main() {
""" + '\n'.join(calls) + """
        Console.WriteLine("FP64_CIL_GUEST_PASS");
    }
}
""")
    subprocess.run(['dotnet', 'build', '-c', 'Release'], cwd=work, check=True, timeout=120)
    subprocess.run(['dotnet', 'bin/Release/net10.0/Check.dll'], cwd=work, check=True, timeout=120)
    subprocess.run(['dotnet', 'publish', '-c', 'Release', '-r', 'linux-x64',
                    '-p:PublishAot=true', '-o', 'native'], cwd=work, check=True, timeout=480)
    subprocess.run([work/'native/Check'], cwd=work, check=True, timeout=120)


with tempfile.TemporaryDirectory() as temp:
    work = Path(temp)
    for row in (batch/'cases.tsv').read_text().splitlines():
        filename, result, *pairs = row.split('\t')
        if Path(filename).name != filename or not filename.endswith('.atto'):
            raise ValueError(filename)
        if result.startswith('E_'):
            compile_case(batch/filename, result)
            rejected += 1
            continue
        fn = compile_case(batch/filename)
        compiled += 1
        if result != 'probe':
            calls.append(f'Equal({fn}.main(),{int(result)}L,{compiled});')
            continue
        probes += 1
        for pair in pairs:
            index, want = pair.split(':')
            expr = f'{fn}.probe({int(index)}L)'
            indices += 1
            if want == 'bounds':
                calls.append('try { _ = ' + expr + '; throw new Exception("missing bounds trap"); }'
                             ' catch (IndexOutOfRangeException) { }')
                bounds += 1
            else:
                calls.append(f'Equal({expr},{int(want)}L,{indices});')
    totals = (compiled, rejected, probes, indices, bounds)
    if totals != (142, 16, 18, 981, 90):
        raise RuntimeError(totals)
    extra = work/'negative.atto'
    for invalid, error in [
        ('if a[0] eq 2.0 then return 7; fi', 'E_LAYOUT_SYNTAX'),
        ('do if a[0] eq 2.0 do return 7; fi', 'E_LAYOUT_SYNTAX'),
        ('if a[0] eq 2.0 { return 7; fi', 'E_LAYOUT_SYNTAX'),
        ('a[0] = 1 . 5;', 'E_LAYOUT_TYPE'),
        ('a[0] = 1. // split token\n 5;', 'E_LAYOUT_TYPE'),
        ('a[0] = b[0];', 'E_LAYOUT_TYPE'),
        ('a[0] = 2.0; } fnc leaked(): int {', 'E_LAYOUT_SYNTAX'),
    ]:
        extra.write_text('pub fnc main(): int { val Array<float> a = [1.0]; ' + invalid + ' return 42; }')
        compile_case(extra, error)
    for selector in ['_', 'a', 'if']:
        extra.write_text(f'pub fnc probe(int {selector}): int {{ val Array<float> a = [1.0]; return 42; }}')
        compile_case(extra, 'E_RESERVED')
    host()
    print('FP64_NET_PASS JIT NativeAOT programs=142 rejections=16 extra=10 probes=18 calls=981 bounds=90')

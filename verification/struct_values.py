"""Run the same generated assemblies under CoreCLR and Linux x64 NativeAOT."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile


def run(*args, timeout=60, **kwargs):
    return subprocess.run(args, text=True, capture_output=True, timeout=timeout, **kwargs)


def check(command, expected=None, **kwargs):
    result = run(*command, **kwargs)
    if result.returncode or (expected is not None and (result.stdout != expected or result.stderr)):
        raise ValueError((command, result.returncode, result.stdout[-2500:], result.stderr[-1500:]))


def qualify(compiler, fixtures, root):
    sys.path.insert(0, str(Path(fixtures).resolve(strict=True)))
    if '--expanded' in sys.argv[3:]:
        from static_overloads import expanded
        entries = list(expanded())
    else:
        from qualify_structs import cases
        entries = list(cases())
        if len(entries) != 128 or len({key for key, _, _ in entries}) != 128:
            raise ValueError('incomplete or duplicate cases')
    for n in (12, 129, 512, 513):
        expr = '+'.join(['1'] * n)
        program = ('define struct A {int x;} fnc main():int {const A a=A::make{' +
                   expr + '};return a.x;}')
        entries.append((f'locals/{2*n-1}', program.encode(), n if n <= 512 else 'E_SOURCE_LIMIT'))
    aliases, calls, refs, results, failures = [], [], [], [], []
    denied = 0
    for i, (key, source, expected) in enumerate(entries):
        name = f'Guest{i}'
        path = root / f'{name}.atto'
        dll = root / f'{name}.dll'
        path.write_bytes(source)
        result = run('dotnet', '--roll-forward', 'Major', compiler, '--assembly-name=' + name, path, dll)
        path.unlink()
        if isinstance(expected, str):
            if (result.returncode != 2 or result.stdout or dll.exists() or dll.is_symlink()
                    or not result.stderr.startswith(expected + ':')):
                failures.append((key, expected, result))
            else:
                denied += 1
            continue
        if result.returncode or not dll.is_file() or dll.is_symlink():
            failures.append((key, expected, result))
            continue
        refs.append(f'<Reference Include="{name}"><HintPath>{name}.dll</HintPath>'
                    f'<Aliases>{name}</Aliases></Reference>')
        aliases.append(f'extern alias {name};')
        calls.append(f'System.Console.WriteLine({name}::AttoGenerated.Functions.main());')
        results.append(f'{expected}\n')
    if failures:
        for key, expected, error in failures[:18]:
            print(key, expected, error.returncode, error.stdout[:100], error.stderr[:200])
        raise SystemExit(f'{len(failures)} compilation failures')
    print('CIL', len(results), 'assemblies,', denied, 'expected rejections', flush=True)
    # The host has direct static references only. Expected values remain in Python.
    (root / 'Program.cs').write_text('\n'.join(aliases + calls) + '\n')
    project = root / 'Guests.csproj'
    project.write_text('<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>'
                       '<OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework>'
                       '<InvariantGlobalization>true</InvariantGlobalization>'
                       '</PropertyGroup><ItemGroup>' + ''.join(refs) + '</ItemGroup></Project>')
    expected = ''.join(results)
    check(['dotnet', 'build', project, '-c', 'Release'], timeout=240)
    check(['dotnet', '--roll-forward', 'Major', root / 'bin/Release/net8.0/Guests.dll'], expected)
    print('CoreCLR', len(results), 'executed guests', flush=True)
    check(['dotnet', 'publish', project, '-c', 'Release', '-r', 'linux-x64', '--self-contained',
           'true', '-p:PublishAot=true', '-o', root / 'published'], timeout=600)
    with tempfile.TemporaryDirectory() as isolated:
        binary = Path(isolated) / 'Guests'
        shutil.copy2(root / 'published/Guests', binary)
        if binary.read_bytes()[:4] != b'\x7fELF':
            raise ValueError('missing Linux native executable')
        check([binary], expected, cwd=isolated, env={'PATH': os.defpath})
    print('NativeAOT', len(results), 'executed guests')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        qualify(Path(sys.argv[1]).resolve(strict=True), sys.argv[2], Path(tmp))

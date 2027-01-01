"""Compile one class per guest. No expected values enter the native build."""
from pathlib import Path
import json
import subprocess
import sys
import tempfile

compiler = Path(sys.argv[1]).resolve()
cases = json.loads(Path(sys.argv[2]).read_text())
if len(cases) != 152 or len({c['id'] for c in cases}) != 152:
    raise ValueError('missing or duplicate cases')

with tempfile.TemporaryDirectory() as work:
    root = Path(work)
    (root / 'signals.csproj').write_text("""<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup>
  <OutputType>Exe</OutputType>
  <TargetFramework>net8.0</TargetFramework>
  <PublishAot>true</PublishAot>
  <InvariantGlobalization>true</InvariantGlobalization>
</PropertyGroup>
</Project>""")
    branches = []
    runs = []
    for index, case in enumerate(cases):
        p = subprocess.run([compiler], input=case['source'].encode(), capture_output=True, timeout=15)
        if case['expected'] == 'reject':
            if p.returncode != 2 or p.stdout or not p.stderr.startswith(b'E_REACTIVE_INT:'):
                raise RuntimeError(case['id'])
            continue
        if p.returncode or not p.stdout:
            raise RuntimeError((case['id'], p.stderr))
        (root / f'G{index}.cs').write_text(f'namespace G{index};\n' + p.stdout.decode())
        branches.append(f'case "{index}": value = G{index}.ReactiveGuest.Run(); break;')
        runs.append((index, case))
    (root / 'Program.cs').write_text("""
long value;
try {
    switch (args[0]) {
""" + '\n'.join(branches) + """
        default: return 2;
    }
} catch (System.OverflowException) {
    System.Console.Error.WriteLine("E_REACTIVE_OVERFLOW");
    return 70;
}
System.Console.WriteLine(value);
return 0;
""")
    subprocess.run(['dotnet', 'publish', '-r', 'linux-x64', '-c', 'Release',
                    '--self-contained', 'true', '-o', 'out'], cwd=root, check=True, timeout=480)
    for index, case in runs:
        p = subprocess.run([root / 'out/signals', str(index)], capture_output=True,
                           text=True, timeout=15)
        expected = case['expected']
        wanted = (70, '', 'E_REACTIVE_OVERFLOW\n') if expected == 'overflow' else (0, str(expected) + '\n', '')
        if (p.returncode, p.stdout, p.stderr) != wanted:
            raise RuntimeError((case['id'], p, wanted))
        print(case['id'], p.returncode, p.stdout.strip() or p.stderr.strip())
    print('Native AOT executions', len(runs), 'compiler rejections', len(cases) - len(runs))

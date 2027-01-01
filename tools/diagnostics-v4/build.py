"""Compile the structured lexer unchanged without requiring the CIL emitter."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
core = here.parents[1] / 'compiler/Ores.Net.Compiler.Core'
source = (core/'StructuredSource.cs').read_text(encoding='utf8')
begin = '    private readonly record struct Token(string Text, int Offset, bool NewlineBefore = false);'
digit = '    private static bool Digit(char c) =>'
if source.count(begin) != 1 or source.count(digit) != 1:
    raise SystemExit('structured lexer boundaries changed')
start = source.index(begin)
block = source[start:source.index('\n    }\n', start)+6]
if block.count('private sealed class Lexer(') != 1:
    raise SystemExit('missing structured lexer')
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for name in ['PortableUnicodeIdentifier', 'QuotedSourceSyntax', 'ContextualTaskBoundary',
                 'StaticSelectAdmission', 'SafeCollectionSourceAdmission']:
        shutil.copy(core/(name+'.cs'), root)
    shutil.copy(here/'Program.cs', root)
    (root/'Lexer.cs').write_text('namespace Ores.Net.Compiler;\ninternal static partial class LexicalProbe\n{\n'
        +block+'\n'+source[source.index(digit):].splitlines()[0]+'\n}\n', encoding='utf8')
    (root/'LexicalProbe.csproj').write_text('''<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework>
<ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>
<TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>''')
    subprocess.run(['dotnet', 'build', '-c', 'Release', '-o', str(Path(sys.argv[1]).resolve())],
                   cwd=root, check=True)

// Compiles the C# that oresnet writes for .NET programs, for every accepted program in
// syntax.json. A warning fails as well.
//   node ci/event-sourced-types.mjs ORESNET.dll EMPTY_DIRECTORY
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const [oresnet, directory] = process.argv.slice(2);
const root = new URL('..', import.meta.url).pathname;
const run = promisify(execFile);
const programs = JSON.parse(readFileSync(`${root}/verification/fixtures/event-sourced-actor-v1/syntax.json`, 'utf8'));
mkdirSync(`${directory}/src`);

let next = 0, accepted = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < programs.length) {
    const number = next++, file = `${directory}/src/p${number}`, { source } = programs[number];
    writeFileSync(`${file}.atto`, source.startsWith('use ') ? source : `use namespace demo;\n${source}`);
    try {
      await run('dotnet', [oresnet, 'emit-event-sourced-actor-v1', `${file}.atto`, '--out', `${file}.cs`]);
    } catch (refused) {
      if (!/oresnet: E_(EVENT_SOURCED_ACTOR|CONST_OVERFLOW): /.test(refused.stderr)) throw refused;
      continue;
    }
    // Many of the programs give their actor the same name.
    writeFileSync(`${file}.cs`, readFileSync(`${file}.cs`, 'utf8').replace('namespace Atto.Generated;', `namespace Atto.Generated.P${number};`));
    accepted++;
  }
}));
if (accepted < 100) throw new Error(`only ${accepted} programs are accepted`);

writeFileSync(`${directory}/types.csproj`, `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>
    <Nullable>enable</Nullable>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="${root}/runtime/Ores.Net.Runtime/Ores.Net.Runtime.csproj" />
  </ItemGroup>
</Project>
`);
await run('dotnet', ['build', `${directory}/types.csproj`, '--nologo', '-v', 'q']).catch(failed => { throw new Error(failed.stdout); });
console.log(`the C# types of ${accepted} programs compile`);

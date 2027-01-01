// Compile one .atto file, run its `main` and exit with the value it returns.
//   node scripts/run-guest-main.mjs COMPILER_DIR HOST_DIR <file>
// COMPILER_DIR holds `oresnet`, used as `compile-structured`, or `atto-cil`,
// used as `--typed-scalar-v1`. It and HOST_DIR come from:
//   dotnet build compiler/Ores.Net.Compiler -c Release -o COMPILER_DIR
//   dotnet build compiler/Atto.Cil.Compiler -c Release -o COMPILER_DIR
//   dotnet build verification/GuestMain -c Release -o HOST_DIR
// Exit 1: the compiler rejected the file. Exit 125: the program did not run.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const [compiler, host, source] = process.argv.slice(2).map(path => resolve(path));
const dir = mkdtempSync(join(tmpdir(), 'atto-guest-'));
try {
  const guest = join(dir, 'OresGenerated.dll');
  const dotnet = args => spawnSync('dotnet', args, {encoding: 'utf8', cwd: dir});
  const cil = join(compiler, 'Atto.Cil.Compiler.dll');
  const isCil = existsSync(cil);
  const built = dotnet(isCil ? [cil, '--typed-scalar-v1', source, guest]
    : [join(compiler, 'oresnet.dll'), 'compile-structured', source, '--out', guest]);
  if (built.status === 0 && existsSync(guest)) {
    const ran = dotnet([join(host, 'GuestMain.dll'), guest]);
    process.stdout.write(ran.stdout ?? '');
    process.stderr.write(ran.error ? `${ran.error}\n` : ran.stderr);
    process.exitCode = ran.status ?? 125;
  } else {
    process.stderr.write(built.error ? `${built.error}\n` : built.stdout + built.stderr);
    // A rejection is `oresnet: ...` with status 1, or `E_...` with status 2 from atto-cil. Anything else is a failure to run it.
    const rejected = isCil ? built.status === 2 && built.stderr.startsWith('E_')
      : built.status === 1 && built.stderr.startsWith('oresnet: ');
    process.exitCode = rejected ? 1 : 125;
  }
} finally {
  rmSync(dir, {recursive: true, force: true});
}

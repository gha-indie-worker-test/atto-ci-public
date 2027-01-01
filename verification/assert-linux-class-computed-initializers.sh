#!/usr/bin/env bash
set -Eeuo pipefail
export LC_ALL=C
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
project=compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj
host=host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj
dotnet build "$project" -c Release
compile() { dotnet run --no-build --project "$project" -c Release -- compile-class-scalar-v1 "$1" --out "$2"; }
source_case() {
  local dir="$1" parameters="$2" body="$3" arguments="$4"
  mkdir -p "$dir"
  cat >"$dir/input.atto" <<EOF
define class Pair as
  pub final int a;
  pub final int b;
  constructor($parameters) {
    $body
  }
end
pub fnc main(): int {
  let Pair p = new Pair($arguments);
  return p.a + p.b;
}
EOF
}
positive() {
  local name="$1" parameters="$2" body="$3" arguments="$4"
  local dir="$work/$name"
  source_case "$dir" "$parameters" "$body" "$arguments"
  # Even an unused final field's checked initializer must execute.
  if [[ "${5:-normal}" == overflow ]]; then
    sed -i 's/return p.a + p.b;/return p.a;/' "$dir/input.atto"
  fi
  mkdir "$dir/repro"
  compile "$dir/input.atto" "$dir/OresGenerated.dll"
  compile "$dir/input.atto" "$dir/repro/OresGenerated.dll"
  test -s "$dir/OresGenerated.dll"
  cmp "$dir/OresGenerated.dll" "$dir/repro/OresGenerated.dll"
  dotnet clean "$host" -c Release -r linux-x64 "-p:GeneratedAssembly=$dir/OresGenerated.dll"
  dotnet publish "$host" -c Release -r linux-x64 -o "$dir/published" "-p:GeneratedAssembly=$dir/OresGenerated.dll" -warnaserror
  local app="$dir/published/oreslang-app"
  test -x "$app"
  file "$app" | grep -q 'ELF 64-bit'
  for sidecar in OresGenerated.dll oreslang-app.runtimeconfig.json oreslang-app.deps.json; do
    test ! -e "$dir/published/$sidecar"
    test ! -L "$dir/published/$sidecar"
  done
  local status=0
  env -i PATH=/usr/bin:/bin timeout --signal=TERM --kill-after=5s 30s "$app" >"$dir/stdout" 2>"$dir/stderr" || status=$?
  if [[ "${5:-normal}" == overflow ]]; then
    test "$status" = 70
    test ! -s "$dir/stdout"
    grep -Fqi overflow "$dir/stderr"
    echo "NET_CLASS_COMPUTED_NATIVE_OVERFLOW $name"
  else
    test "$status" = 0
    printf '42\n' >"$dir/expected"
    cmp "$dir/expected" "$dir/stdout"
    test ! -s "$dir/stderr"
    echo "NET_CLASS_COMPUTED_NATIVE_PASS $name"
  fi
  sha256sum "$dir/input.atto" "$dir/OresGenerated.dll" "$app"
}
negative() {
  local name="$1" parameters="$2" body="$3" arguments="$4"
  local dir="$work/$name"
  source_case "$dir" "$parameters" "$body" "$arguments"
  local status=0
  compile "$dir/input.atto" "$dir/OresGenerated.dll" >"$dir/stdout" 2>"$dir/stderr" || status=$?
  test "$status" = 1
  test ! -e "$dir/OresGenerated.dll"
  test ! -L "$dir/OresGenerated.dll"
  test ! -s "$dir/stdout"
  mapfile -t diagnostics <"$dir/stderr"
  test "${#diagnostics[@]}" = 1
  [[ "${diagnostics[0]}" == 'oresnet: E_CLASS_INIT: '* ]]
  echo "NET_CLASS_COMPUTED_REJECT $name"
}
positive direct 'int x, int y' 'self.b = y; self.a = x;' '19, 23'
positive literal '' 'self.a = 20; self.b = 22;' ''
positive dependency 'int x' 'self.a = x; self.b = self.a + 2;' '20'
positive reversed 'int x' 'self.b = x; self.a = self.b - 2;' '22'
positive unused_field_overflow 'int x' 'self.a = x; self.b = self.a + 9223372036854775807;' '42' overflow
negative missing 'int x' 'self.a = x + 1;' '20'
negative premature 'int x' 'self.a = self.b + 1; self.b = x;' '20'
negative duplicate 'int x' 'self.a = x; self.a = x + 1; self.b = 22;' '20'
negative unknown 'int x' 'self.a = z; self.b = x;' '20'
negative wrong_type 'int x' 'self.a = true; self.b = x;' '20'
negative self_read 'int x' 'self.a = self.a + 1; self.b = x;' '20'
echo "NET_CLASS_COMPUTED_SUMMARY positive=4 runtime_traps=1 negative=6 failures=0"

#!/bin/sh
# Usage: sh check_library_profiles.sh COMMON LLVM JAVA
# Supply an independently pinned atto-common-source checkout. Use the
# compiler locks for source identity, never for choosing the verifier.
set -eu
common=$(realpath "${1:?atto-common-source checkout required}")
llvm=$(realpath "${2:?atto-source.llvm checkout required}")
java=$(realpath "${3:?atto-source.java checkout required}")
corpus=$(realpath "$(dirname "$0")/../../libraries/v1")
manifest="$common/tools/atto-stdlib/Cargo.toml"
echo "Verifier $(git -C "$common" rev-parse HEAD)"
for backend in llvm java; do
    case "$backend" in
        llvm) compiler=$llvm ;;
        java) compiler=$java ;;
    esac
    echo "$backend $(git -C "$compiler" rev-parse HEAD)"
    cargo run -q --locked --manifest-path "$manifest" -- --compiler "$compiler" \
        check-profile --upstream "$common" --backend "$backend"
    python3 - "$compiler" "$corpus" <<'PY'
import json, pathlib, sys
compiler, corpus = map(pathlib.Path, sys.argv[1:])
sys.path.insert(0, str(corpus))
from run_cli_backend import REQUIRED_CASES, validate_corpus
cases = sorted((corpus / 'cases').glob('*.atto'))
validate_corpus(cases)
for name in sorted(REQUIRED_CASES):
    if (corpus / 'cases' / name).read_bytes() != (compiler / 'tests/atto_libraries' / name).read_bytes():
        raise SystemExit(f'library guest differs from shared corpus: {name}')
lock = json.loads((compiler / 'vendor/atto-stdlib/lock.json').read_text())
print('Library source pin', lock['upstream'])
for layer in ('core', 'alloc', 'std'):
    units = [u for u in lock['units'] if u['source'].startswith(f'stdlib/{layer}/')]
    if not units:
        raise SystemExit(f'missing {layer} coverage')
    print(layer, len(units), 'verified lock entries, including',
          sum('variant_reason' in u for u in units), 'local variants')
print('PASS', len(REQUIRED_CASES), 'v1 library fixtures match (source check only)')
PY
done

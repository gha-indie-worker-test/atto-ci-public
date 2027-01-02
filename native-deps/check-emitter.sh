#!/bin/sh
# Exercise the host boundary without building an AOT guest or loading a module.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
digest=$(printf '%064d' 0)
source="$tmp/test.atto"
cat > "$source" <<'ATTO'
import store from "native:archive_store";
pub fnc main(Bytes payload): int {
    const db = store.open_blocking();
    defer db.close();
    const int row = db.append_blocking(payload);
    const stmt = db.prepare_verify_blocking();
    defer stmt.close();
    return stmt.verify_blocking(row, payload);
}
ATTO
emit() {
    sh "$here/../driver" --native-session-v1 "$1" archive_store session_blocking "$2" "$source" > "$tmp/result"
}
reject() {
    if emit "$@"; then exit 1; fi
    test ! -s "$tmp/result"
}
emit regular "$digest"
grep -Fq '"a00p00s00r02"u8' "$tmp/result"
reject tenant "$digest"
reject regular "${digest}0"
printf '\ntrailing\n' >> "$source"
reject regular "$digest"

# The checker receives an empty environment. Simulate incompatible output.
export ATTO_SESSION_CHECKER="$tmp/checker"
for response in 'a00r00"x' 'a00s00r01' 'a00p00r01' 'a00r00a00' 'a00r01' 'a00p00p00r00' 'a00c00r00'; do
    printf "#!/bin/sh\necho '%s'\n" "$response" > "$tmp/checker"
    chmod 700 "$tmp/checker"
    reject regular "$digest"
done
printf '#!/bin/sh\necho a00r00\nexit 1\n' > "$tmp/checker"
reject regular "$digest"
